import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

const questions = [
  ['Fácil', '¿Qué significa IC?', ['Dentro del personaje', 'Información del servidor', 'Fuera del personaje'], 0],
  ['Fácil', '¿Qué haces si tienes una duda sobre la normativa?', ['Paras la escena para discutir', 'Consultas al staff por el canal indicado', 'Cambias de personaje'], 1],
  ['Fácil', '¿Qué significa OOC?', ['Un aviso policial', 'Un lugar del mapa', 'Fuera del personaje'], 2],
  ['Intermedia', 'Ves en un directo dónde se esconde otro personaje. ¿Puedes ir a buscarlo?', ['Sí, si llevas máscara', 'Solo si tu personaje obtiene esa información en rol', 'Sí, si tienes un clip'], 1],
  ['Intermedia', '¿Cuál es un ejemplo de forzar el rol de otro jugador?', ['Preguntarle si está herido', 'Describir lo que intenta tu personaje', 'Dar por hecho que acepta tu acción sin dejarle responder'], 2],
  ['Intermedia', 'Hay un fallo del juego en plena escena. ¿Qué haces?', ['Avisas por el cauce previsto y sigues las indicaciones del staff', 'Aprovechas el fallo para salir ganando', 'Das por anulada la escena por tu cuenta'], 0],
  ['Difícil', 'Un amigo te manda por privado datos sobre una escena que tu personaje no presenció. ¿Qué haces?', ['Los usas si coinciden con tus sospechas', 'Los compartes IC como un rumor sin fuente', 'Dejas esa información fuera del rol y buscas pistas que tu personaje pueda conocer'], 2],
  ['Difícil', 'Crees que otro jugador ha incumplido una norma durante una escena. ¿Qué haces?', ['Guardas el contexto y lo reportas por el cauce del servidor', 'Le sancionas por tu cuenta dentro del rol', 'Buscas que otros jugadores lo presionen para admitirlo'], 0],
  ['Difícil', 'Tu personaje está en peligro y tienes una salida que pondría su vida en riesgo sin motivo. ¿Qué priorizas?', ['Escapar aunque la acción sea inverosímil', 'Actuar de forma coherente con el peligro y el valor de su vida', 'Desconectarte para salvar el inventario'], 1],
  ['Difícil', 'Un jugador anuncia «te quito la radio y te ato». ¿Cómo debería plantearlo?', ['Como una acción consumada', 'Como un intento que permita reaccionar y respete la escena', 'Como una orden OOC'], 1],
  ['Difícil', 'Reconoces a alguien enmascarado por su nombre sobre el avatar. ¿Qué haces?', ['Buscas indicios válidos dentro del rol', 'Lo identificas por el nombre que ves en pantalla', 'Lo anuncias por radio como sospechoso confirmado'], 0],
  ['Difícil', 'Se cae tu conexión en mitad de una detención. ¿Qué haces al volver?', ['Aprovechas para cambiar de sitio', 'Das por terminada la detención', 'Avisas y retomas la escena según lo acordado con los implicados o el staff'], 2],
  ['Difícil', 'Dos jugadores discrepan sobre cómo ocurrió una escena. ¿Cómo lo gestionas?', ['Guardas pruebas y pides una revisión por el canal correspondiente', 'Repites la escena por tu cuenta', 'Publicas los nombres para que decida el chat general'], 0],
  ['Difícil', 'Tu personaje oye un aviso de radio que dice «hay un coche negro en el puerto». ¿Qué sabe?', ['Quién conduce y qué pretende', 'Que se comunicó la presencia de un coche negro en el puerto', 'La matrícula y el destino del coche'], 1],
  ['Difícil', 'Un rival te insulta IC y te molesta personalmente. ¿Cómo actúas?', ['Lo persigues fuera de la partida', 'Respondes con insultos personales por Discord', 'Separas el conflicto IC del personal y, si cruza un límite, lo comunicas por el cauce previsto'], 2],
  ['Difícil', 'Un amigo te muestra en Discord un clip que parece justificar a tu personaje. ¿Cómo lo usas?', ['Lo presentas al staff como prueba OOC si hace falta', 'Tu personaje lo cita como testigo presencial', 'Tu personaje usa automáticamente todo lo que aparece en el clip'], 0],
  ['Difícil', 'Una animación falla y tu personaje atraviesa una puerta cerrada. ¿Qué haces?', ['Sacas a otros personajes por la misma puerta', 'Evitas sacar ventaja y avisas si el fallo afecta a la escena', 'Aprovechas para recoger objetos y luego reportas el fallo'], 1],
  ['Difícil', 'Tras rolear una lesión seria, el juego permite que tu personaje corra. ¿Cómo sigues?', ['Corres porque el juego lo permite', 'Actúas como si la lesión hubiera desaparecido', 'Mantienes las consecuencias narrativas de la lesión según la normativa'], 2],
  ['Difícil', 'Te llega un aviso OOC del staff sobre tu conducta durante una escena. ¿Qué haces con esa información?', ['La tratas como una comunicación fuera del personaje', 'Tu personaje la cuenta como un aviso policial', 'La conviertes en un rumor dentro del rol'], 0],
  ['Difícil', 'Quieres recuperar un objeto y sabes OOC quién lo tiene. ¿Cómo arrancas la investigación?', ['Vas directamente a su casa', 'Buscas pistas que tu personaje pueda descubrir y actúas a partir de ellas', 'Pides a un amigo que te dé esa información IC sin motivo'], 1],
];

export const whitelistCommand = new SlashCommandBuilder().setName('panel-whitelist')
  .setDescription('Publica el panel para realizar el test de whitelist')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export const whitelistResultCommand = new SlashCommandBuilder().setName('resultado-whitelist')
  .setDescription('Consulta el último resultado de whitelist de un jugador')
  .addUserOption(option => option.setName('usuario').setDescription('Jugador').setRequired(true));

export function createWhitelist(db, isStaff) {
  db.exec('CREATE TABLE IF NOT EXISTS whitelist_results (user TEXT PRIMARY KEY, score INTEGER NOT NULL, passed INTEGER NOT NULL, completed_at TEXT NOT NULL)');
  if (!db.prepare('PRAGMA table_info(whitelist_results)').all().some(column => column.name === 'total')) {
    db.exec('ALTER TABLE whitelist_results ADD COLUMN total INTEGER NOT NULL DEFAULT 9');
  }
  const save = db.prepare('INSERT INTO whitelist_results(user,score,passed,completed_at,total) VALUES (?,?,?,?,?) ON CONFLICT(user) DO UPDATE SET score=excluded.score, passed=excluded.passed, completed_at=excluded.completed_at, total=excluded.total');
  const read = db.prepare('SELECT * FROM whitelist_results WHERE user = ?');
  const sessions = new Map();
  const threshold = 16;
  const retryMs = 30 * 60 * 1000;
  const button = (id, label, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

  function questionView(session) {
    const [level, question, answers] = questions[session.index];
    return {
      embeds: [{ title: 'Whitelist · ' + level, description: '**' + question + '**\n\n' +
        answers.map((answer, i) => '**' + 'ABC'[i] + '.** ' + answer).join('\n'),
        color: 0x40cbb0, footer: { text: 'Pregunta ' + (session.index + 1) + ' de ' + questions.length } }],
      components: [new ActionRowBuilder().addComponents(answers.map((_, i) =>
        button('wl:' + session.id + ':' + session.index + ':' + i, 'ABC'[i])))],
    };
  }

  return async function handleWhitelist(interaction) {
    const ephemeral = { flags: MessageFlags.Ephemeral };
    if (interaction.isChatInputCommand() && interaction.commandName === 'resultado-whitelist') {
      if (!isStaff(interaction)) {
        await interaction.reply({ content: 'Solo el staff puede consultar resultados.', ...ephemeral });
        return true;
      }
      const user = interaction.options.getUser('usuario', true);
      const result = read.get(user.id);
      const content = result ? '<@' + user.id + '> · **' + (result.passed ? 'Aprobado' : 'Pendiente de aprobar')
        + '** · ' + result.score + '/' + result.total : 'Este jugador aún no ha completado el test.';
      await interaction.reply({ content, ...ephemeral });
      return true;
    }
    if (interaction.isChatInputCommand() && interaction.commandName === 'panel-whitelist') {
      if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: 'Necesitas Gestionar servidor.', ...ephemeral });
      } else {
        await interaction.reply({
          embeds: [{ title: 'Whitelist de roleplay', color: 0x40cbb0,
            description: 'Responde ' + questions.length + ' preguntas. Necesitas ' + threshold + ' aciertos. El resultado se muestra en privado.' }],
          components: [new ActionRowBuilder().addComponents(button('wl:start', 'Empezar test', ButtonStyle.Primary))],
        });
      }
      return true;
    }
    if (!interaction.isButton() || !interaction.customId.startsWith('wl:')) return false;
    const owner = interaction.user.id;
    if (interaction.customId === 'wl:start') {
      const previous = read.get(owner);
      const now = Date.now();
      if (previous?.passed || (previous && now - Date.parse(previous.completed_at) < retryMs)) {
        const text = previous.passed ? 'Ya aprobaste el test.' : 'Puedes volver a intentarlo <t:' +
          Math.ceil((Date.parse(previous.completed_at) + retryMs) / 1000) + ':R>.';
        await interaction.reply({ content: text, ...ephemeral });
        return true;
      }
      for (const [id, session] of sessions) if (session.expires <= now) sessions.delete(id);
      const session = { id: interaction.id, index: 0, score: 0, expires: now + 15 * 60 * 1000 };
      sessions.set(owner, session);
      await interaction.reply({ ...questionView(session), ...ephemeral });
      return true;
    }
    const [, id, index, answer] = interaction.customId.split(':');
    const session = sessions.get(owner);
    if (!session || session.expires <= Date.now() || id !== session.id || Number(index) !== session.index || !/^[012]$/.test(answer)) {
      await interaction.reply({ content: 'Esta pregunta ya no está activa. Abre el test desde el panel.', ...ephemeral });
      return true;
    }
    if (Number(answer) === questions[session.index][3]) session.score++;
    session.index++;
    if (session.index < questions.length) {
      await interaction.update(questionView(session));
      return true;
    }
    const passed = session.score >= threshold;
    save.run(owner, session.score, Number(passed), new Date().toISOString(), questions.length);
    sessions.delete(owner);
    await interaction.update({
      embeds: [{ title: passed ? '✓ Test aprobado' : 'Test completado',
        description: 'Aciertos: **' + session.score + '/' + questions.length + '**.\n' +
          (passed ? 'El resultado ha quedado registrado.' : 'Puedes volver a intentarlo en 30 minutos.'),
        color: passed ? 0x40cbb0 : 0xe5a449 }],
      components: [],
    });
    return true;
  };
}
