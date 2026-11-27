import { createWhitelist, whitelistCommand, whitelistResultCommand } from './whitelist.js';
import { formRows, openingDescription } from './forms.js';
import { channelName, options, transcript } from './presentation.js';
import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  ActionRowBuilder, AuditLogEvent, ButtonBuilder, ButtonStyle, ChannelType, Client, Events,
  GatewayIntentBits, MessageFlags, ModalBuilder, OverwriteType, Partials, PermissionFlagsBits,
  SlashCommandBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';

const { DISCORD_TOKEN, GUILD_ID, STAFF_ROLE_ID, TICKET_CATEGORY_ID, TICKET_REVIEW_CATEGORY_ID, TICKET_FEEDBACK_FORUM_ID } = process.env;
const MEMBER_LOG_CHANNEL_ID = process.env.MEMBER_LOG_CHANNEL_ID || '1575647527334715424';
if (!DISCORD_TOKEN || ![GUILD_ID, STAFF_ROLE_ID, TICKET_CATEGORY_ID, TICKET_REVIEW_CATEGORY_ID].every(id => /^\d{17,20}$/.test(id))) {
  throw new Error('Completa .env siguiendo .env.example.');
}

const categories = {
  soporte: 'Soporte técnico',
  dudas: 'Dudas',
  reporte: 'Reporte',
  donacion: 'Donaciones',
  ck: 'Solicitud de CK',
  apelacion: 'Apelación',
};

const roles = {
  base: process.env.STAFF_ROLE_ID,
  moderator: process.env.STAFF_MODERATOR_ROLE_ID,
  admin: process.env.STAFF_ADMIN_ROLE_ID,
  lead: process.env.STAFF_LEAD_ROLE_ID,
  founder: process.env.STAFF_FOUNDER_ROLE_ID,
  support: process.env.STAFF_SUPPORT_ROLE_ID,
  trainee: process.env.STAFF_TRAINEE_ROLE_ID,
};
const adminRoles = [roles.admin, roles.lead, roles.founder].filter(Boolean);
const moderatorRoles = [roles.moderator, ...adminRoles];
const staffRoles = [...new Set(Object.values(roles).filter(Boolean))];
const archiveVariables = {
  soporte: 'TICKET_SUPPORT_FORUM_ID',
  dudas: 'TICKET_QUESTIONS_FORUM_ID',
  reporte: 'TICKET_REPORT_FORUM_ID',
  apelacion: 'TICKET_APPEAL_FORUM_ID',
  ck: 'TICKET_CK_FORUM_ID',
  donacion: 'TICKET_DONATION_FORUM_ID',
};
const forumIds = Object.fromEntries(Object.entries(archiveVariables).map(([category, key]) => [category, process.env[key]]));
const missingForums = Object.entries(archiveVariables).filter(([, key]) => !/^\d{17,20}$/.test(process.env[key]));
if (missingForums.length) throw new Error('Faltan IDs válidos para: ' + missingForums.map(([, key]) => key).join(', '));
if (new Set(Object.values(forumIds)).size !== Object.keys(archiveVariables).length ||
    Object.values(forumIds).includes(TICKET_FEEDBACK_FORUM_ID)) {
  throw new Error('Cada tipo de ticket necesita un foro de archivo distinto del foro de revisión.');
}
if (![roles.moderator, roles.admin, ...staffRoles].every(id => /^\d{17,20}$/.test(id))
    || [roles.base, roles.support, roles.trainee].some(id => moderatorRoles.includes(id))
    || adminRoles.includes(roles.moderator)) {
  throw new Error('Configura IDs válidos para los rangos de staff, Moderador y Administrador.');
}
const accessGroup = category => {
  if (category === 'donacion') return 'donacion';
  if (category === 'apelacion') return 'apelacion';
  return category === 'ck' ? 'restricted' : 'general';
};
const groupRoles = {
  general: staffRoles,
  apelacion: moderatorRoles,
  restricted: adminRoles,
  donacion: [roles.lead, roles.founder].filter(Boolean),
};
const readCategories = interaction => JSON.stringify(Object.keys(categories).filter(category => canManage(interaction, category)));

mkdirSync('data', { recursive: true });
const databaseName = process.env.TICKET_DB_NAME || 'tickets.sqlite';
if (!/^[a-zA-Z0-9_-]+\.sqlite$/.test(databaseName)) throw new Error('TICKET_DB_NAME debe ser un nombre terminado en .sqlite.');
const db = new DatabaseSync('data/' + databaseName);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY, channel TEXT UNIQUE NOT NULL, owner TEXT NOT NULL,
    category TEXT NOT NULL, subject TEXT NOT NULL, assigned TEXT, closed INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_open_ticket ON tickets(owner, category) WHERE closed = 0;
  CREATE TABLE IF NOT EXISTS case_cards (
    ticket INTEGER PRIMARY KEY, message TEXT, pending TEXT
  );
  CREATE TABLE IF NOT EXISTS journal (
    id INTEGER PRIMARY KEY, ticket INTEGER NOT NULL, time TEXT NOT NULL,
    action TEXT NOT NULL, actor TEXT, details TEXT NOT NULL
  );
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS sanctions (
    id INTEGER PRIMARY KEY, player TEXT NOT NULL, kind TEXT NOT NULL,
    reason TEXT NOT NULL, moderator TEXT NOT NULL, time TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sanctions_player ON sanctions(player, id);
  CREATE TABLE IF NOT EXISTS appeal_links (
    ticket INTEGER PRIMARY KEY, sanction INTEGER NOT NULL
  );
`);
const sanctionById = db.prepare('SELECT * FROM sanctions WHERE id = ?');
db.exec('CREATE TABLE IF NOT EXISTS appeal_guests (ticket INTEGER PRIMARY KEY, member TEXT NOT NULL)');
const appealGuest = db.prepare('SELECT member FROM appeal_guests WHERE ticket = ?');
const saveGuest = db.prepare('INSERT OR REPLACE INTO appeal_guests VALUES (?, ?)');
const findSanction = db.prepare('SELECT * FROM sanctions WHERE id = ? AND player = ?');
const addSanction = db.prepare('INSERT INTO sanctions(player,kind,reason,moderator,time) VALUES (?,?,?,?,?)');
const addAppealLink = db.prepare('INSERT INTO appeal_links(ticket,sanction) VALUES (?,?)');
const appealLink = db.prepare('SELECT sanction FROM appeal_links WHERE ticket = ?');
const playerSanctions = db.prepare('SELECT * FROM sanctions WHERE player = ? ORDER BY id DESC LIMIT 5 OFFSET ?');
const playerTickets = db.prepare('SELECT * FROM tickets WHERE owner = ? AND category IN (SELECT value FROM json_each(?)) ORDER BY id DESC LIMIT 5 OFFSET ?');
const playerCounts = db.prepare('SELECT (SELECT count(*) FROM tickets WHERE owner = ? AND category IN (SELECT value FROM json_each(?))) AS tickets, (SELECT count(*) FROM sanctions WHERE player = ?) AS sanctions');

const byChannel = db.prepare('SELECT * FROM tickets WHERE channel = ?');
const byId = db.prepare('SELECT * FROM tickets WHERE id = ?');
const insertEvent = db.prepare('INSERT INTO journal(ticket,time,action,actor,details) VALUES (?,?,?,?,?)');
const journal = db.prepare('SELECT time,action,actor,details FROM journal WHERE ticket = ? ORDER BY id');
const record = (ticket, action, actor, details = {}) =>
  insertEvent.run(ticket, new Date().toISOString(), action, actor, JSON.stringify(details));

function writeTicket(update, audit) {
  db.exec('BEGIN');
  try {
    const result = update();
    audit(result);
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildInvites, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  partials: [Partials.Message],
  allowedMentions: { parse: [] },
});
const selectPlayer = option => option.setName('usuario').setDescription('Cuenta de Discord del jugador').setRequired(true);
const handleWhitelist = createWhitelist(db, interaction => isStaff(interaction));
const commands = [
  whitelistCommand,
  whitelistResultCommand,
  new SlashCommandBuilder().setName('invitar-sancionador').setDescription('Invita a la apelación al miembro de soporte que registró la sanción'),

  new SlashCommandBuilder().setName('enviar-a-revision').setDescription('Envía este ticket al foro de fallos y sugerencias')
    .addStringOption(option => option.setName('tipo').setDescription('Etiqueta de la publicación').setRequired(true)
      .addChoices({ name: 'Fallo', value: 'Fallo' }, { name: 'Sugerencia', value: 'Sugerencia' }))
    .addStringOption(option => option.setName('resumen').setDescription('Resumen que acompaña a la conversación del ticket')
      .setRequired(true).setMaxLength(1500)),

  new SlashCommandBuilder().setName('sancion').setDescription('Registra una sanción de roleplay')
    .addUserOption(selectPlayer)
    .addStringOption(option => option.setName('tipo').setDescription('Tipo de sanción').setRequired(true)
      .addChoices({ name: 'Aviso', value: 'Aviso' }, { name: 'Suspensión', value: 'Suspensión' },
        { name: 'Expulsión', value: 'Expulsión' }, { name: 'Otra', value: 'Otra' }))
    .addStringOption(option => option.setName('motivo').setDescription('Motivo').setMaxLength(500).setRequired(true)),
  new SlashCommandBuilder().setName('ver-sancion').setDescription('Consulta los datos de una sanción registrada')
    .addIntegerOption(option => option.setName('numero').setDescription('Número de la sanción').setMinValue(1).setRequired(true)),
  new SlashCommandBuilder().setName('jugador').setDescription('Consulta los tickets y sanciones de un jugador')
    .addUserOption(selectPlayer)
    .addIntegerOption(option => option.setName('pagina').setDescription('Página del historial').setMinValue(1).setMaxValue(1000000)),

  new SlashCommandBuilder().setName('bandeja').setDescription('Consulta los tickets abiertos del staff'),
  new SlashCommandBuilder().setName('panel-tickets').setDescription('Publica el panel general de tickets')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('historial-ticket').setDescription('Exporta el historial de un ticket')
    .addIntegerOption(option => option.setName('numero').setDescription('Número del ticket').setMinValue(1).setRequired(true)),
];

commands.push(new SlashCommandBuilder().setName('ficha-ticket')
  .setDescription('Publica o actualiza la ficha del ticket de este canal'));

const archiveForums = {};
let memberLogChannel;
let ready = false;
client.once(Events.ClientReady, async () => {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const [guildRoles, category, reviewCategory, forums, memberLog] = await Promise.all([
      guild.roles.fetch(), guild.channels.fetch(TICKET_CATEGORY_ID),
      guild.channels.fetch(TICKET_REVIEW_CATEGORY_ID), Promise.all(Object.values(forumIds).map(id => guild.channels.fetch(id))),
      guild.channels.fetch(MEMBER_LOG_CHANNEL_ID),
    ]);
    const issues = [];
    if (staffRoles.some(id => !guildRoles.has(id) || id === guild.id)) {
      issues.push('Comprueba los IDs de los roles del staff.');
    }
    if (memberLog?.type !== ChannelType.GuildText || memberLog.guildId !== guild.id) {
      issues.push('MEMBER_LOG_CHANNEL_ID debe ser un canal de texto de este servidor.');
    } else {
      const botMember = await guild.members.fetchMe();
      const permissions = memberLog.permissionsFor(botMember);
      if (!permissions?.has(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages | PermissionFlagsBits.EmbedLinks)) {
        issues.push('El bot necesita Ver canal, Enviar mensajes e Insertar enlaces en el canal de entradas y salidas.');
      }
    }
    if (category?.type !== ChannelType.GuildCategory) {
      issues.push('TICKET_CATEGORY_ID debe ser el ID de la categoría Tickets · Sin asignar. Cópialo del encabezado de la categoría.');
    }
    if (reviewCategory?.type !== ChannelType.GuildCategory || reviewCategory.id === category?.id) {
      issues.push('TICKET_REVIEW_CATEGORY_ID debe apuntar a una categoría distinta para Tickets · En revisión.');
    }
    memberLogChannel = memberLog;
    for (const [index, ticketType] of Object.keys(forumIds).entries()) {
      const group = accessGroup(ticketType);
      const forum = forums[index];
      if (forum?.type !== ChannelType.GuildForum || guildRoles.some(role =>
        !groupRoles[group].includes(role.id) && !role.permissions.has(PermissionFlagsBits.Administrator)
        && forum.permissionsFor(role)?.has(PermissionFlagsBits.ViewChannel))
        || forum.permissionOverwrites.cache.some(overwrite => overwrite.type === OverwriteType.Member
          && overwrite.id !== client.user.id && overwrite.allow.has(PermissionFlagsBits.ViewChannel))) {
        issues.push('Revisa el tipo y los permisos del foro para ' + archiveVariables[ticketType] + '.');
      }
      archiveForums[ticketType] = forum;
    }
    if (issues.length) throw new Error(issues.join('\n'));
    for (const command of commands) await guild.commands.create(command.toJSON());
    const obsolete = (await guild.commands.fetch()).find(command => command.name === 'pedir-informacion');
    if (obsolete) await obsolete.delete();
    const openTickets = db.prepare('SELECT * FROM tickets WHERE closed = 0');
    for (const ticket of openTickets.all()) {
      const channel = await guild.channels.fetch(ticket.channel).catch(error => {
        if (error.code !== 10003) throw error;
        return null;
      });
      if (channel?.type !== ChannelType.GuildText) continue;
      await channel.permissionOverwrites.set(await ticketPermissions(guild, ticket));
      await moveOpenTicket(channel, ticket);
    }
    ready = true;
    console.log('Bot de tickets listo.');
  } catch (error) {
    console.error(error);
    client.destroy();
    process.exitCode = 1;
  }
});

const opening = new Set();
const closing = new Set();
const hasRole = (interaction, allowed) => interaction.memberPermissions.has(PermissionFlagsBits.Administrator)
  || allowed.some(id => interaction.member.roles.cache.has(id));
const isStaff = interaction => hasRole(interaction, staffRoles);
const canManage = (interaction, category) => hasRole(interaction, groupRoles[accessGroup(category)]);
const ticketAccess = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles];
const deniedThreads = [PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.CreatePrivateThreads, PermissionFlagsBits.SendMessagesInThreads];

async function ticketPermissions(guild, ticket) {
  const memberIds = [...new Set([
    ticket.owner,
    ticket.id && appealGuest.get(ticket.id)?.member,
  ].filter(Boolean))];
  const [members] = await Promise.all([
    Promise.all(memberIds.map(id => guild.members.fetch(id).catch(() => null))),
  ]);
  const staff = groupRoles[accessGroup(ticket.category)]
    .map(id => guild.roles.resolve(id))
    .filter(Boolean);
  const players = members.filter(Boolean);
  return [
    { id: guild.roles.everyone, deny: [PermissionFlagsBits.ViewChannel] },
    ...staff.map(role => ({ id: role, allow: ticketAccess, deny: deniedThreads })),
    ...players.map(member => ({ id: member, allow: ticketAccess, deny: deniedThreads })),
    { id: client.user, allow: ticketAccess },
  ];
}
const privateReply = content => ({ content, flags: MessageFlags.Ephemeral });
const row = component => new ActionRowBuilder().addComponents(component);
const input = (id, label, max, style = TextInputStyle.Short) =>
  row(new TextInputBuilder().setCustomId(id).setLabel(label).setMaxLength(max).setStyle(style).setRequired(true));
const button = (id, label, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

const getCard = db.prepare('SELECT * FROM case_cards WHERE ticket = ?');
const saveCard = db.prepare(`
  INSERT INTO case_cards(ticket,message) VALUES (?,?)
  ON CONFLICT(ticket) DO UPDATE SET message = excluded.message
`);
const cardUpdates = new Map();

async function refreshCard(channel, id) {
  const previous = cardUpdates.get(id);
  const update = (previous ?? Promise.resolve()).catch(() => {}).then(() => renderCard(channel, id));
  cardUpdates.set(id, update);
  try {
    await update;
  } finally {
    if (cardUpdates.get(id) === update) cardUpdates.delete(id);
  }
}

db.exec('CREATE TABLE IF NOT EXISTS ticket_names(ticket INTEGER PRIMARY KEY, username TEXT NOT NULL); CREATE INDEX IF NOT EXISTS ticket_category_id ON tickets(category,id)');
const categoryNumber = db.prepare('SELECT count(*) AS number FROM tickets WHERE category = ? AND id <= ?');
const storedName = db.prepare('SELECT username FROM ticket_names WHERE ticket = ?');
const rememberName = db.prepare('INSERT OR IGNORE INTO ticket_names VALUES (?,?)');

function caseNumber(ticket) {
  return categoryNumber.get(ticket.category, ticket.id).number;
}

const renames = new Map();
function renameChannel(channel, name) {
  const active = renames.get(channel.id);
  if (active) {
    active.name = name;
    return;
  }
  const task = { name };
  renames.set(channel.id, task);
  (async () => {
    let applied = channel.name;
    while (applied !== task.name) {
      const requested = task.name;
      await channel.setName(requested);
      applied = requested;
    }
  })().catch(console.error).finally(() => renames.delete(channel.id));
}

async function moveOpenTicket(channel, ticket) {
  if (ticket.closed) return;
  const parent = ticket.assigned ? TICKET_REVIEW_CATEGORY_ID : TICKET_CATEGORY_ID;
  if (channel.parentId !== parent) await channel.setParent(parent, { lockPermissions: false });
}

async function renderCard(channel, id) {
  const ticket = byId.get(id);
  const card = getCard.get(id);
  const username = storedName.get(id)?.username || (await client.users.fetch(ticket.owner).catch(() => null))?.username || ticket.owner;
  rememberName.run(id, username);
  const number = caseNumber(ticket);
  renameChannel(channel, channelName(ticket, false, number, username));
  const state = ticket.closed ? '🔴 Cerrado' : ticket.assigned ? '🔵 En revisión' : '🟢 Abierto';
  const opening = openingEvent.get(id);
  const details = opening ? JSON.parse(opening.details) : {};
  const payload = {
    content: null,
    embeds: [{
      color: ticket.closed ? 0xe75b61 : ticket.assigned ? 0x5799ee : 0x40cbb0,
      author: { name: 'Centro de ayuda' },
      title: categories[ticket.category] + ' #' + String(number).padStart(4, '0'),
      description: details.description || ticket.subject,
      fields: [
        { name: 'Abierto por', value: '<@' + ticket.owner + '>', inline: true },
        { name: 'Estado', value: state, inline: true },
        { name: 'Responsable', value: ticket.assigned ? '<@' + ticket.assigned + '>' : 'Por asignar', inline: true },
      ],
      footer: { text: 'El equipo guarda el historial para hacer seguimiento.' },
    }],
    components: [new ActionRowBuilder().addComponents(
      button('tickets:timeline:0', 'Historial', ButtonStyle.Secondary),
      ...(!ticket.closed && !ticket.assigned ? [button('tickets:claim', 'Asignármelo', ButtonStyle.Primary)] : []),
      ...(!ticket.closed ? [button('tickets:close', 'Cerrar', ButtonStyle.Danger)] : []),
    )],
  };
  if (card?.message) {
    try {
      await channel.messages.edit(card.message, payload);
      return;
    } catch (error) {
      if (error.code !== 10008) throw error;
    }
  }
  const message = await channel.send(payload);
  saveCard.run(id, message.id);
}

const closingEvent = db.prepare("SELECT details FROM journal WHERE ticket = ? AND action = 'cerrado' ORDER BY id DESC LIMIT 1");
const openingEvent = db.prepare("SELECT time, details FROM journal WHERE ticket = ? AND action = 'abierto' ORDER BY id LIMIT 1");

const pageSize = 5;
const countEvents = db.prepare('SELECT count(*) AS total FROM journal WHERE ticket = ?');
const pageEvents = db.prepare('SELECT time,action,actor,details FROM journal WHERE ticket = ? ORDER BY id LIMIT ? OFFSET ?');

function timeline(ticket, requestedPage) {
  const lastPage = Math.max(0, Math.ceil(countEvents.get(ticket.id).total / pageSize) - 1);
  const page = Math.max(0, Math.min(requestedPage, lastPage));
  const entries = pageEvents.all(ticket.id, pageSize, page * pageSize).map(event => {
    const details = JSON.parse(event.details);
    const excerpt = (details.content || details.description || details.reason || details.text || '')
      .replace(/\s+/g, ' ').slice(0, 180);
    const attachments = details.attachments?.length;
    return '<t:' + Math.floor(Date.parse(event.time) / 1000) + ':f> · **' + event.action + '**'
      + (event.actor ? ' · <@' + event.actor + '>' : '')
      + (excerpt ? '\n> ' + excerpt : '')
      + (attachments ? '\n' + attachments + ' adjunto(s)' : '');
  });
  return {
    content: '**Cronología privada · #' + ticket.id + ' · ' + (page + 1) + '/' + (lastPage + 1) + '**\n\n'
      + (entries.join('\n\n') || 'Todavía no hay eventos.')
      + '\n\nHistorial completo con `/historial-ticket numero:' + ticket.id + '`.',
    components: [new ActionRowBuilder().addComponents(
      button('tickets:page:' + (page - 1), 'Anterior', ButtonStyle.Secondary).setDisabled(page === 0),
      button('tickets:page:' + (page + 1), 'Siguiente', ButtonStyle.Secondary).setDisabled(page === lastPage),
    )],
  };
}

async function openTicket(interaction, category) {
  const owner = interaction.user.id;
  const key = owner + '/' + category;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const existing = db.prepare('SELECT channel FROM tickets WHERE owner = ? AND category = ? AND closed = 0').get(owner, category);
  if (existing || opening.has(key)) {
    return interaction.editReply(existing ? 'Ya tienes un ticket abierto: <#' + existing.channel + '>.' : 'Tu ticket se está creando.');
  }
  opening.add(key);
  try {
    const subject = interaction.fields.getTextInputValue('subject');
    const description = openingDescription(category, interaction.fields);
    let sanction;
    if (category === 'apelacion' && interaction.fields.fields.has('sanction')) {
      const reference = interaction.fields.getTextInputValue('sanction').trim();
      if (reference) {
        const number = /^#?([0-9]{1,15})$/.exec(reference);
        sanction = number && findSanction.get(Number(number[1]), owner);
        if (!sanction) return interaction.editReply('No encontramos una sanción con ese número para tu cuenta. Comprueba el número o deja el campo vacío.');
      }
    }
    const channel = await interaction.guild.channels.create({
      name: 'ticket-' + category,
      type: ChannelType.GuildText,
      parent: TICKET_CATEGORY_ID,
      permissionOverwrites: await ticketPermissions(interaction.guild, { owner, category }),
    });
    let id;
    try {
      id = writeTicket(
        () => db.prepare('INSERT INTO tickets(channel,owner,category,subject) VALUES (?,?,?,?)')
          .run(channel.id, owner, category, subject).lastInsertRowid,
        ticket => {
          rememberName.run(ticket, interaction.user.username);
          record(ticket, 'abierto', owner, { description, username: interaction.user.username });
          if (sanction) addAppealLink.run(ticket, sanction.id);
        },
      );
    } catch (error) {
      await channel.delete('Fallo al guardar el ticket').catch(console.error);
      throw error;
    }
    await interaction.editReply('Ticket #' + id + ' creado en <#' + channel.id + '>.');
    await refreshCard(channel, id);
  } finally {
    opening.delete(key);
  }
}

async function copyTicketConversation(channel, thread, ticketId) {
  const messages = [];
  let before;
  for (;;) {
    const page = await channel.messages.fetch({ limit: 100, before });
    if (!page.size) break;
    messages.push(...page.values());
    before = page.lastKey();
    if (page.size < 100) break;
  }
  messages.reverse();
  const opened = openingEvent.get(ticketId);
  const opening = opened && JSON.parse(opened.details).description;
  if (opening) await thread.send({ embeds: [{ title: 'Formulario inicial', description: opening, color: 0x40cbb0 }] });
  for (const message of messages) {
    if (message.author.bot) continue;
    const attachments = message.attachments.map(file => ({ name: file.name, url: file.url, type: file.contentType }));
    const author = message.author.username;
    const header = '**' + author + '** · <t:' + Math.floor(message.createdTimestamp / 1000) + ':f>';
    const body = message.content || '';
    const files = attachments.map(file => ({ attachment: file.url, name: file.name }));
    if (body || files.length) {
      await thread.send({ content: header + '\n' + body.slice(0, 1900), files });
      if (body.length > 1900) await thread.send(body.slice(1900));
    }
  }
}

async function archiveTicket(ticket, channel, closer, reason, channelName, closedAt) {
  const number = String(caseNumber(ticket)).padStart(4, '0');
  const title = categories[ticket.category] + ' #' + number;
  const linked = appealLink.get(ticket.id);
  const opened = openingEvent.get(ticket.id);
  const field = (name, value) => ({ name, value, inline: true });
  const mention = id => id ? '<@' + id + '>' : 'Sin asignar';
  const stamp = time => '<t:' + Math.floor(Date.parse(time) / 1000) + ':f>';
  const starter = {
    embeds: [{
      color: 0xe75b61,
      title: '🔴 ' + title + ' · Cerrado',
      description: '**Asunto**\n' + ticket.subject,
      fields: [
        field('Abierto por', mention(ticket.owner)),
        field('Responsable', mention(ticket.assigned)),
        field('Cerrado por', mention(closer)),
        field('Canal', channelName),
        field('Apertura', opened ? stamp(opened.time) : 'Sin registro'),
        field('Cierre', stamp(closedAt)),
        ...(linked ? [field('Sanción vinculada', '#' + linked.sanction)] : []),
        { name: 'Motivo del cierre', value: reason },
      ],
      footer: { text: 'Expediente interno #' + ticket.id },
    }],
    components: [row(button('tickets:download:' + ticket.id, 'Descargar HTML', ButtonStyle.Primary))],
  };
  const archiveForum = archiveForums[ticket.category];
  const tag = archiveForum.availableTags.find(item => item.name === categories[ticket.category]);
  if (!tag && archiveForum.flags?.has('RequireTag')) {
    throw new Error('El foro exige una etiqueta. Crea la etiqueta ' + categories[ticket.category] + ' o desactiva ese requisito.');
  }
  const username = storedName.get(ticket.id)?.username || ticket.owner;
  const thread = await archiveForum.threads.create({
    name: '🔴 ' + title + ' · ' + username,
    appliedTags: tag ? [tag.id] : [],
    message: starter,
  });
  try {
    await copyTicketConversation(channel, thread, ticket.id);
    return thread;
  } catch (error) {
    await thread.delete('Archivo incompleto; el ticket original sigue abierto').catch(console.error);
    throw error;
  }
}

async function closeTicket(interaction, ticket) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (byId.get(ticket.id).closed || closing.has(ticket.id)) return interaction.editReply('El ticket ya se está cerrando o está cerrado.');
  closing.add(ticket.id);
  const reason = interaction.fields.getTextInputValue('reason');
  try {
    await interaction.channel.permissionOverwrites.edit(ticket.owner, {
      SendMessages: false, CreatePublicThreads: false, CreatePrivateThreads: false, SendMessagesInThreads: false,
    });
    const username = storedName.get(ticket.id)?.username || ticket.owner;
    const name = channelName({ ...ticket, closed: true }, false, caseNumber(ticket), username);
    const closedAt = new Date().toISOString();
    let archive;
    try {
      archive = await archiveTicket(ticket, interaction.channel, interaction.user.id, reason, name, closedAt);
    } catch (error) {
      await interaction.channel.permissionOverwrites.edit(ticket.owner, { SendMessages: true }).catch(console.error);
      throw error;
    }
    writeTicket(
      () => db.prepare('UPDATE tickets SET closed = 1 WHERE id = ?').run(ticket.id),
      () => record(ticket.id, 'cerrado', interaction.user.id, { reason, channelName: name, archiveThread: archive.id }),
    );
    try {
      const recipient = await client.users.fetch(ticket.owner);
      const number = String(caseNumber(ticket)).padStart(4, '0');
      await recipient.send({
        embeds: [{
          color: 0xe75b61,
          title: '🔴 ' + categories[ticket.category] + ' #' + number + ' · Cerrado',
          fields: [{ name: 'Resolución', value: reason }],
        }],
      });
    } catch (error) {
      console.error(error);
      await archive.send('No se pudo enviar el aviso de cierre por mensaje directo al jugador.').catch(console.error);
    }
    await archive.setLocked(true).catch(console.error);
    await interaction.editReply('Ticket cerrado. El historial está disponible en el foro de archivo.').catch(console.error);
    try {
      await interaction.channel.delete('Ticket #' + ticket.id + ' archivado');
    } catch (error) {
      console.error(error);
      await refreshCard(interaction.channel, ticket.id).catch(console.error);
      await interaction.editReply('El historial está guardado. Discord no pudo borrar el canal. Revisa el permiso Gestionar canales y bórralo desde Discord.');
    }
  } finally {
    closing.delete(ticket.id);
  }
}

const inboxFilters = { todos: 'Todos', mios: 'Mis tickets', libres: 'Sin asignar' };
const inboxPageSize = 6;
const inboxWhere = `
  WHERE closed = 0 AND category IN (SELECT value FROM json_each(?)) AND (?!='mios' OR assigned = ?) AND (?!='libres' OR assigned IS NULL)
`;
const countInbox = db.prepare('SELECT count(*) AS total FROM tickets ' + inboxWhere);
const readInbox = db.prepare('SELECT * FROM tickets ' + inboxWhere + ' ORDER BY id LIMIT ? OFFSET ?');

function inboxView(interaction, filter, requestedPage) {
  const args = [readCategories(interaction), filter, interaction.user.id, filter];
  const { total } = countInbox.get(...args);
  const last = Math.max(0, Math.ceil(total / inboxPageSize) - 1);
  const page = Math.max(0, Math.min(requestedPage, last));
  const tickets = readInbox.all(...args, inboxPageSize, page * inboxPageSize);
  const controls = new ActionRowBuilder().addComponents(
    button('tickets:inbox:' + filter + ':' + (page - 1), 'Anterior', ButtonStyle.Secondary).setDisabled(page === 0),
    button('tickets:inbox:' + filter + ':' + (page + 1), 'Siguiente', ButtonStyle.Secondary).setDisabled(page === last),
    button('tickets:inbox:' + filter + ':' + page + ':refresh', 'Actualizar', ButtonStyle.Primary),
  );
  return {
    embeds: [{
      title: 'Bandeja del staff',
      color: 0x40cbb0,
      description: total ? inboxFilters[filter] + ' · ' + total + ' · Del más antiguo al más reciente'
        : 'No hay tickets abiertos en este filtro.',
      fields: tickets.map(ticket => {
        const number = String(caseNumber(ticket)).padStart(4, '0');
        const opened = openingEvent.get(ticket.id);
        const time = opened ? ' · Abierto <t:' + Math.floor(Date.parse(opened.time) / 1000) + ':R>' : '';
        const responsible = ticket.assigned ? 'Responsable <@' + ticket.assigned + '>' : 'Sin asignar';
        return {
          name: (ticket.assigned ? '🔵 ' : '🟢 ') + categories[ticket.category] + ' #' + number,
          value: '<#' + ticket.channel + '> · <@' + ticket.owner + '>\n' + ticket.subject + '\n' + responsible + time,
        };
      }),
      footer: { text: 'Página ' + (page + 1) + ' de ' + (last + 1) },
    }],
    components: [new ActionRowBuilder().addComponents(
      Object.entries(inboxFilters).map(([key, label]) => button('tickets:inbox:' + key + ':0', label,
        filter === key ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(filter === key)),
    ), controls],
  };
}

async function sendToFeedbackForum(interaction) {
  if (!isStaff(interaction)) return interaction.reply(privateReply('Esta acción es solo para el staff.'));
  const ticket = byChannel.get(interaction.channelId);
  if (!ticket || ticket.closed || !canManage(interaction, ticket.category)) return interaction.reply(privateReply('Usa este comando dentro de un ticket abierto que puedas gestionar.'));
  if (!TICKET_FEEDBACK_FORUM_ID) return interaction.reply(privateReply('Configura TICKET_FEEDBACK_FORUM_ID en el bot.'));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const forum = await interaction.guild.channels.fetch(TICKET_FEEDBACK_FORUM_ID);
  if (forum?.type !== ChannelType.GuildForum || Object.values(forumIds).includes(forum.id) ||
      forum.permissionsFor(interaction.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)) {
    return interaction.editReply('Configura un foro privado de revisión distinto del foro de archivo.');
  }
  const type = interaction.options.getString('tipo', true);
  const tag = forum.availableTags.find(candidate => candidate.name === type);
  if (!tag) return interaction.editReply('Falta la etiqueta ' + type + ' en el foro de revisión.');
  const summary = interaction.options.getString('resumen', true);
  const number = String(caseNumber(ticket)).padStart(4, '0');
  const reference = categories[ticket.category] + ' #' + number;
  const post = await forum.threads.create({
    name: (type + ' · ' + reference + ' · ' + summary.trim().split(/\r?\n/, 1)[0]).slice(0, 100),
    appliedTags: [tag.id],
    message: {
      embeds: [{
        title: type + ' · ' + reference,
        description: summary,
        color: type === 'Fallo' ? 0xe5a449 : 0x40cbb0,
        fields: [{ name: 'Enviado por', value: '<@' + interaction.user.id + '>' }],
      }],
      allowedMentions: { parse: [] },
    },
  });
  try {
    await copyTicketConversation(interaction.channel, post, ticket.id);
  } catch (error) {
    console.error(error);
    try {
      await post.delete('Copia incompleta de la conversación');
    } catch (cleanupError) {
      console.error(cleanupError);
      return interaction.editReply('No se pudo completar la copia. Revisa la publicación parcial <#' + post.id + '>.');
    }
    return interaction.editReply('No se pudo copiar la conversación. El ticket sigue abierto. Revisa los permisos del foro y los adjuntos antes de reintentar.');
  }
  record(ticket.id, 'enviado a revisión', interaction.user.id, { type, post: post.id });
  return interaction.editReply('Publicado en <#' + post.id + '>.');
}

async function handleInteraction(interaction) {
  if (interaction.guildId !== GUILD_ID) {
    return interaction.reply(privateReply('Este bot está configurado para otro servidor. Revisa GUILD_ID.'));
  }
  if (!ready) {
    return interaction.reply(privateReply('El bot todavía está arrancando. Vuelve a intentarlo en unos segundos.'));
  }
  if (await handleWhitelist(interaction)) return;
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === 'invitar-sancionador') {
      const ticket = byChannel.get(interaction.channelId);
      if (ticket?.category !== 'apelacion' || ticket.closed || closing.has(ticket.id) || !canManage(interaction, 'apelacion')) {
        return interaction.reply(privateReply('Este comando requiere una apelación abierta y permisos de Moderador.'));
      }
      const linked = appealLink.get(ticket.id);
      const sanction = linked && sanctionById.get(linked.sanction);
      if (!sanction) return interaction.reply(privateReply('La apelación debe estar vinculada a una sanción.'));
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const member = await interaction.guild.members.fetch(sanction.moderator).catch(() => null);
      if (!member || ![roles.base, roles.support, roles.trainee].some(id => id && member.roles.cache.has(id))) {
        return interaction.editReply('Quien registró la sanción debe tener un rol de Soporte del servidor.');
      }
      if (member.permissions.has(PermissionFlagsBits.Administrator) || moderatorRoles.some(id => member.roles.cache.has(id))) {
        return interaction.editReply('Quien registró la sanción ya puede acceder por su rango.');
      }
      if (byId.get(ticket.id).closed || closing.has(ticket.id)) return interaction.editReply('El ticket se está cerrando.');
      await interaction.channel.permissionOverwrites.edit(member, {
        ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true,
        CreatePublicThreads: false, CreatePrivateThreads: false, SendMessagesInThreads: false,
      });
      saveGuest.run(ticket.id, member.id);
      record(ticket.id, 'sancionador invitado', interaction.user.id, { member: member.id });
      return interaction.editReply('Se ha dado acceso a <@' + member.id + '> a esta apelación.');
    }
    if (interaction.commandName === 'enviar-a-revision') return sendToFeedbackForum(interaction);
    if (interaction.commandName === 'ver-sancion') {
      if (!isStaff(interaction)) return interaction.reply(privateReply('Esta acción es solo para el staff.'));
      const sanction = sanctionById.get(interaction.options.getInteger('numero', true));
      if (!sanction || (!canManage(interaction, 'apelacion') && sanction.moderator !== interaction.user.id)) return interaction.reply(privateReply('Sanción no disponible.'));
      return interaction.reply({ flags: MessageFlags.Ephemeral, embeds: [{
        title: 'Sanción #' + sanction.id + ' · ' + sanction.kind,
        description: sanction.reason,
        fields: [
          { name: 'Jugador', value: '<@' + sanction.player + '>', inline: true },
          { name: 'Registrada por', value: '<@' + sanction.moderator + '>', inline: true },
          { name: 'Fecha', value: '<t:' + Math.floor(Date.parse(sanction.time) / 1000) + ':f>', inline: true },
        ],
      }] });
    }
    if (['sancion', 'jugador'].includes(interaction.commandName)) {
      if (!isStaff(interaction)) return interaction.reply(privateReply('Esta acción es solo para el staff.'));
      const player = interaction.options.getUser('usuario', true);
      if (interaction.commandName === 'sancion') {
        const kind = interaction.options.getString('tipo', true);
        const reason = interaction.options.getString('motivo', true);
        const { lastInsertRowid } = addSanction.run(player.id, kind, reason, interaction.user.id, new Date().toISOString());
        return interaction.reply(privateReply('Sanción #' + lastInsertRowid + ' registrada para <@' + player.id + '>.'));
      }
      const page = interaction.options.getInteger('pagina') ?? 1;
      const offset = (page - 1) * 5;
      const counts = playerCounts.get(player.id, readCategories(interaction), player.id);
      const showSanctions = canManage(interaction, 'apelacion');
      const sanctions = (showSanctions ? playerSanctions.all(player.id, offset) : []).map(sanction => ({
        name: 'Sanción #' + sanction.id + ' · ' + sanction.kind,
        value: sanction.reason + '\nRegistrada por <@' + sanction.moderator + '> · <t:' + Math.floor(Date.parse(sanction.time) / 1000) + ':d>',
      }));
      const tickets = playerTickets.all(player.id, readCategories(interaction), offset).map(ticket => {
        const linked = appealLink.get(ticket.id);
        const closure = closingEvent.get(ticket.id);
        const archive = closure && JSON.parse(closure.details).archiveThread;
        return {
          name: categories[ticket.category] + ' #' + String(caseNumber(ticket)).padStart(4, '0'),
          value: (ticket.closed ? (archive ? 'Cerrado · <#' + archive + '>' : 'Cerrado') : 'Abierto · <#' + ticket.channel + '>')
            + (linked ? ' · Sanción #' + linked.sanction : '') + '\n' + ticket.subject,
        };
      });
      return interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [{ title: 'Historial de ' + player.username, color: 0x40cbb0,
          description: (showSanctions ? counts.sanctions + ' sanciones · ' : '') + counts.tickets + ' tickets · Página ' + page,
          fields: [...sanctions, ...tickets] }],
      });
    }
    if (interaction.commandName === 'bandeja') {
      if (!isStaff(interaction)) return interaction.reply(privateReply('La bandeja es privada para el staff.'));
      return interaction.reply({ ...inboxView(interaction, 'todos', 0), flags: MessageFlags.Ephemeral });
    }
    if (interaction.commandName === 'panel-tickets') {
      if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return interaction.reply(privateReply('Permiso insuficiente.'));
      return interaction.reply({
        embeds: [{ color: 0x40cbb0, author: { name: interaction.guild.name },
          title: 'Centro de ayuda', description: 'Elige el motivo de tu consulta. Se abrirá un canal privado contigo y el equipo.',
          fields: [{ name: 'Sigue tu ticket por el color del canal', value: '🟢 Abierto   ·   🔵 En revisión' }],
          footer: { text: 'El equipo guarda el historial para hacer seguimiento.' } }],
        components: [row(new StringSelectMenuBuilder().setCustomId('tickets:category').setPlaceholder('¿En qué te ayudamos?')
          .addOptions(Object.entries(categories).map(([value, label]) => ({ value, label, emoji: options[value][0], description: options[value][1] }))))],
      });
    }
    if (interaction.commandName === 'ficha-ticket') {
      if (!isStaff(interaction)) return interaction.reply(privateReply('Solo el staff puede publicar la ficha.'));
      const ticket = byChannel.get(interaction.channelId);
      if (!ticket || !canManage(interaction, ticket.category)) return interaction.reply(privateReply('Ticket no disponible.'));
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await moveOpenTicket(interaction.channel, ticket);
      await refreshCard(interaction.channel, ticket.id);
      return interaction.editReply('Ficha disponible en este canal.');
    }
    if (interaction.commandName === 'historial-ticket') {
      if (!isStaff(interaction)) return interaction.reply(privateReply('Solo el staff puede exportar el historial.'));
      const ticket = byId.get(interaction.options.getInteger('numero', true));
      if (!ticket || !canManage(interaction, ticket.category)) return interaction.reply(privateReply('Ticket no disponible.'));
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const events = journal.all(ticket.id).map(event => ({ ...event, details: JSON.parse(event.details) }));
      const attachment = Buffer.from(JSON.stringify({ ticket, events }, null, 2));
      if (attachment.length > 9_000_000) return interaction.editReply('El historial supera el tamaño de exportación. Está guardado en SQLite.');
      return interaction.editReply({ files: [{ attachment, name: 'ticket-' + ticket.id + '.json' }] });
    }
  }
  if (interaction.isButton() && interaction.customId.startsWith('tickets:form:')) {
    return interaction.reply(privateReply('Abre tu ticket desde el panel general del Centro de ayuda.'));
  }
  const selectedCategory = interaction.isStringSelectMenu() && interaction.customId === 'tickets:category'
    ? interaction.values[0] : null;
  if (selectedCategory && Object.hasOwn(categories, selectedCategory)) {
    return interaction.showModal(new ModalBuilder().setCustomId('tickets:open:' + selectedCategory)
      .setTitle(categories[selectedCategory]).addComponents(...formRows(selectedCategory)));
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('tickets:open:')) {
    const category = interaction.customId.split(':')[2];
    if (Object.hasOwn(categories, category)) return openTicket(interaction, category);
  }
  if (!interaction.isButton() && !interaction.isModalSubmit()) return;
  const id = interaction.customId;
  if (interaction.isButton() && id.startsWith('tickets:inbox:')) {
    if (!isStaff(interaction)) return interaction.reply(privateReply('La bandeja es privada para el staff.'));
    const [, , filter, page] = id.split(':');
    if (!Object.hasOwn(inboxFilters, filter) || !Number.isSafeInteger(Number(page))) return;
    return interaction.update(inboxView(interaction, filter, Number(page)));
  }
  if (interaction.isButton() && id.startsWith('tickets:download:')) {
    const ticket = byId.get(Number(id.split(':')[2]));
    const events = ticket ? journal.all(ticket.id) : [];
    const closure = events.findLast(event => event.action === 'cerrado');
    const details = closure ? JSON.parse(closure.details) : {};
    if (!ticket || !canManage(interaction, ticket.category) || interaction.channelId !== details.archiveThread) {
      return interaction.reply(privateReply('Solo el staff puede descargar este historial desde el archivo.'));
    }
    if (!ticket?.closed) return interaction.reply(privateReply('El historial aún no está disponible.'));
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const name = details.channelName?.replace(/^[^\p{L}\p{N}]+/u, '');
    const title = categories[ticket.category] + ' #' + String(caseNumber(ticket)).padStart(4, '0');
    return interaction.editReply({
      content: 'Descarga el archivo y ábrelo en el navegador.',
      files: [{ name: (name || 'ticket-' + ticket.id) + '.html',
        attachment: transcript(ticket, title, events, actor => client.users.cache.get(actor)?.username) }],
    });
  }
  if (interaction.isButton() && (id.startsWith('tickets:timeline:') || id.startsWith('tickets:page:'))) {
    if (!isStaff(interaction)) return interaction.reply(privateReply('La cronología es privada para el staff.'));
    const ticket = byChannel.get(interaction.channelId);
    if (!ticket || !canManage(interaction, ticket.category)) return interaction.reply(privateReply('El expediente no está disponible.'));
    const payload = timeline(ticket, Number(id.split(':')[2]));
    if (id.startsWith('tickets:page:')) return interaction.update(payload);
    return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
  }
  if (['tickets:request', 'tickets:answer', 'tickets:save-request', 'tickets:save-answer'].includes(id)) {
    return interaction.reply(privateReply('Podéis continuar la conversación en el chat del ticket.'));
  }
  if (!['tickets:claim', 'tickets:close', 'tickets:resolution'].includes(id)) return;
  const ticket = byChannel.get(interaction.channelId);
  if (!ticket || ticket.closed) return interaction.reply(privateReply('Este ticket está cerrado o no existe.'));
  if (!canManage(interaction, ticket.category)) return interaction.reply(privateReply('No tienes permiso para gestionar este ticket.'));
  if (closing.has(ticket.id)) return interaction.reply(privateReply('El ticket se está cerrando.'));
  if (interaction.isButton() && interaction.customId === 'tickets:claim') {
    if (ticket.assigned) return interaction.reply(privateReply('Ya está asignado a <@' + ticket.assigned + '>.'));
    writeTicket(
      () => db.prepare('UPDATE tickets SET assigned = ? WHERE id = ?').run(interaction.user.id, ticket.id),
      () => record(ticket.id, 'asignado', interaction.user.id),
    );
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const updated = byId.get(ticket.id);
    const [move, card] = await Promise.allSettled([
      moveOpenTicket(interaction.channel, updated),
      refreshCard(interaction.channel, ticket.id),
    ]);
    for (const result of [move, card]) {
      if (result.status === 'rejected') console.error(result.reason);
    }
    const warning = move.status === 'rejected' || card.status === 'rejected'
      ? ' Ejecuta /ficha-ticket para reintentar la actualización.' : '';
    await interaction.editReply('Ticket asignado a <@' + interaction.user.id + '>.' + warning);
    return;
  }
  if (interaction.isButton() && interaction.customId === 'tickets:close') {
    return interaction.showModal(new ModalBuilder().setCustomId('tickets:resolution').setTitle('Cerrar ticket')
      .addComponents(input('reason', 'Motivo del cierre', 500, TextInputStyle.Paragraph)));
  }
  if (interaction.isModalSubmit() && interaction.customId === 'tickets:resolution') return closeTicket(interaction, ticket);
}

const inviteSnapshots = new Map();
const joinLogQueue = new Map();

async function readInviteSnapshot(guild) {
  const [invites, vanity] = await Promise.all([
    guild.invites.fetch(),
    guild.fetchVanityData().catch(() => null),
  ]);
  return {
    invites: new Map(invites.map(invite => [invite.code, {
      uses: invite.uses ?? 0,
      inviterId: invite.inviterId ?? invite.inviter?.id ?? null,
    }])),
    vanityUses: vanity?.uses ?? null,
  };
}

async function refreshInviteSnapshot(guild) {
  try {
    inviteSnapshots.set(guild.id, await readInviteSnapshot(guild));
  } catch (error) {
    console.error('No se pudo actualizar la caché de invitaciones.', error);
  }
}

function identifyInvite(previous, current) {
  if (!previous || !current) return null;
  const changed = [];
  for (const [code, invite] of current.invites) {
    const oldUses = previous.invites.get(code)?.uses ?? 0;
    if (invite.uses > oldUses) {
      changed.push({ code, inviterId: invite.inviterId, uses: invite.uses - oldUses });
    }
  }
  if (changed.length === 1) {
    return { kind: 'invitación', code: changed[0].code, inviterId: changed[0].inviterId };
  }
  if (changed.length > 1) return { kind: 'invitación no identificada', reason: 'Hubo varios usos de invitación a la vez.' };
  if (current.vanityUses !== null && previous.vanityUses !== null && current.vanityUses > previous.vanityUses) {
    return { kind: 'enlace personalizado del servidor', inviterId: null };
  }
  return { kind: 'no identificada', reason: 'El enlace pudo caducar, ser de un solo uso o coincidir con otra entrada.' };
}

function memberLogEmbed(member, joined, details = {}) {
  const user = member.user;
  const embed = {
    color: joined ? 0x40cbb0 : 0xe75b61,
    author: {
      name: joined ? 'Nuevo miembro' : 'Miembro que salió',
      icon_url: user.displayAvatarURL({ size: 128 }),
    },
    description: (joined ? '👋 ' : '🚪 ') + '**' + user.username.replace(/([_*~`|])/g, '\\$1') + '** '
      + (joined ? 'se ha unido al servidor.' : 'ha salido del servidor.'),
    thumbnail: { url: user.displayAvatarURL({ size: 256 }) },
    fields: [
      { name: 'Cuenta', value: '<t:' + Math.floor(user.createdTimestamp / 1000) + ':R>', inline: true },
      { name: 'Miembros ahora', value: String(member.guild.memberCount), inline: true },
    ],
    footer: { text: 'ID: ' + user.id },
    timestamp: new Date().toISOString(),
  };
  if (joined) {
    embed.fields.push({
      name: 'Se unió',
      value: '<t:' + Math.floor(member.joinedTimestamp / 1000) + ':F>',
      inline: true,
    });
    embed.fields.push({
      name: 'Enlace usado',
      value: details.kind === 'invitación' ? '[discord.gg/' + details.code + '](https://discord.gg/' + details.code + ')'
        : details.kind,
      inline: true,
    });
    embed.fields.push({
      name: 'Invitado por',
      value: details.inviterId ? '<@' + details.inviterId + '>' : 'No identificado',
      inline: true,
    });
    if (details.reason) embed.fields.push({ name: 'Nota', value: details.reason });
  } else {
    embed.fields.push({ name: 'Forma de salida', value: details.kind || 'No determinada', inline: true });
    if (details.actorId) embed.fields.push({ name: 'Acción realizada por', value: '<@' + details.actorId + '>', inline: true });
    if (details.reason) embed.fields.push({ name: 'Motivo', value: details.reason });
  }
  return embed;
}

async function logMemberJoin(member) {
  const previous = inviteSnapshots.get(member.guild.id);
  let current = null;
  try {
    current = await readInviteSnapshot(member.guild);
    inviteSnapshots.set(member.guild.id, current);
  } catch (error) {
    console.error('No se pudieron consultar las invitaciones al registrar una entrada.', error);
  }
  const details = identifyInvite(previous, current);
  await memberLogChannel.send({ embeds: [memberLogEmbed(member, true, details || {
    kind: 'no identificada',
    reason: 'No había una referencia previa de invitaciones.',
  })] });
}

async function findDepartureAction(member, departedAt) {
  await new Promise(resolve => setTimeout(resolve, 1200));
  for (const [type, label] of [
    [AuditLogEvent.MemberBanAdd, 'Baneado'],
    [AuditLogEvent.MemberKick, 'Expulsado'],
  ]) {
    try {
      const logs = await member.guild.fetchAuditLogs({ type, limit: 6 });
      const entry = logs.entries.find(item =>
        item.targetId === member.id && Math.abs(departedAt - item.createdTimestamp) < 60_000);
      if (entry) return {
        kind: label,
        actorId: entry.executorId,
        reason: entry.reason || null,
      };
    } catch (error) {
      console.error('No se pudo consultar la auditoría de salidas.', error);
      return { kind: 'No determinada', reason: 'El bot necesita Ver registro de auditoría para identificar expulsiones y baneos.' };
    }
  }
  return { kind: 'Salida del servidor' };
}

client.on(Events.InviteCreate, invite => {
  if (invite.guild) refreshInviteSnapshot(invite.guild);
});
client.on(Events.InviteDelete, invite => {
  if (invite.guild) refreshInviteSnapshot(invite.guild);
});

client.once(Events.ClientReady, async readyClient => {
  for (const guild of readyClient.guilds.cache.values()) {
    await refreshInviteSnapshot(guild);
  }
});

client.on(Events.GuildMemberAdd, member => {
  if (member.user.bot) return;
  const previous = joinLogQueue.get(member.guild.id) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(() => logMemberJoin(member));
  joinLogQueue.set(member.guild.id, current);
  current.catch(console.error).finally(() => {
    if (joinLogQueue.get(member.guild.id) === current) joinLogQueue.delete(member.guild.id);
  });
});

client.on(Events.GuildMemberRemove, member => {
  if (member.user.bot) return;
  const departedAt = Date.now();
  findDepartureAction(member, departedAt)
    .then(details => memberLogChannel?.send({ embeds: [memberLogEmbed(member, false, details)] }))
    .catch(console.error);
});

client.on(Events.InteractionCreate, interaction => {
  handleInteraction(interaction).catch(async error => {
    console.error(error);
    const message = 'La operación no pudo completarse. Revisa el estado del ticket antes de volver a intentarlo.';
    if (interaction.deferred) await interaction.editReply(message).catch(console.error);
    else if (!interaction.replied) await interaction.reply(privateReply(message)).catch(console.error);
  });
});

function embeddedMedia(message) {
  return message.embeds?.flatMap(embed => {
    if (embed.video?.url && /\.(mp4|webm)(?:[?#]|$)/i.test(embed.video.url)) {
      return [{ url: embed.video.url, name: 'GIF o vídeo' }];
    }
    const image = embed.image ?? (embed.type === 'gifv' ? embed.thumbnail : null);
    return image?.url ? [{ url: image.url, name: 'Vista previa', type: 'image/webp' }] : [];
  }) ?? [];
}

function capture(action, message) {
  const ticket = byChannel.get(message.channelId);
  if (!ticket || message.author?.bot) return;
  record(ticket.id, action, message.author?.id ?? null, {
    messageId: message.id,
    username: message.author?.username ?? null,
    content: message.content ?? null,
    media: embeddedMedia(message),
    attachments: message.attachments?.map(file => ({ name: file.name, url: file.url, size: file.size, type: file.contentType })) ?? [],
  });
}

client.on(Events.MessageCreate, message => capture('mensaje', message));
client.on(Events.MessageUpdate, (previous, message) => {
  if (previous.partial || previous.content !== message.content ||
      previous.attachments.map(file => file.id).join() !== message.attachments.map(file => file.id).join() ||
      JSON.stringify(embeddedMedia(previous)) !== JSON.stringify(embeddedMedia(message))) {
    capture('editado', message);
  }
});
client.on(Events.MessageDelete, message => capture('borrado', message));
client.on(Events.MessageBulkDelete, messages => {
  for (const message of messages.values()) capture('borrado', message);
});
client.on(Events.ChannelDelete, channel => {
  const ticket = byChannel.get(channel.id);
  if (!ticket) return;
  writeTicket(
    () => db.prepare('UPDATE tickets SET closed = 1 WHERE id = ?').run(ticket.id),
    () => record(ticket.id, 'canal borrado', null),
  );
});
client.on(Events.Error, console.error);
await client.login(DISCORD_TOKEN);







