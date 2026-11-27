import { ActionRowBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';

const short = (id, label, max = 100, optional = false) => ({ id, label, max, optional });
const long = (id, label, max) => ({ id, label, max, multiline: true });
const proof = short('proof', 'Enlace a un clip o captura', 350, true);

export const forms = {
  soporte: [
    short('subject', '¿Qué función te da problemas?'),
    long('error', '¿Qué ocurre al intentar usarla?', 700),
    short('steps', '¿Qué pasos seguiste antes del fallo?', 350, true),
    proof,
  ],
  dudas: [
    short('subject', '¿Sobre qué tema tienes dudas?'),
    long('question', '¿Qué te gustaría saber?', 1000),
  ],
  reporte: [
    short('subject', '¿Qué quieres reportar?'),
    short('when', '¿Cuándo ocurrió aproximadamente?'),
    short('who', 'Personajes o usuarios implicados', 150, true),
    long('scene', 'Describe lo que viste en la escena', 700),
    proof,
  ],
  donacion: [
    short('subject', '¿Qué necesitas sobre tu aportación?'),
    long('question', 'Explica tu consulta sobre la donación', 800),
    short('date', 'Fecha aproximada de la aportación', 80, true),
    short('reference', 'Referencia del recibo, si la tienes', 100, true),
  ],
  ck: [
    short('subject', '¿Qué personaje está sujeto al CK?'),
    short('kind', '¿Es un CK propio o de otro personaje?'),
    short('characters', 'Otros personajes o usuarios implicados', 140, true),
    long('context', 'Motivo y contexto de la solicitud', 750),
    proof,
  ],
  apelacion: [
    short('subject', '¿Qué sanción quieres apelar?'),
    short('character', 'Nombre del personaje o cuenta sancionada'),
    short('sanction', 'Número de sanción, si lo tienes', 16, true),
    long('reason', '¿Por qué pides que revisemos la sanción?', 750),
    proof,
  ],
};

export function formRows(category) {
  return forms[category].map(field => new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(field.id).setLabel(field.label).setMaxLength(field.max)
      .setStyle(field.multiline ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(!field.optional),
  ));
}

export function openingDescription(category, fields) {
  // Accept the previous modal if a player had it open during the update.
  if (fields.fields.has('description')) return fields.getTextInputValue('description');
  return forms[category].map(field => {
    const value = fields.getTextInputValue(field.id).trim();
    return value ? field.label + '\n' + value : '';
  }).filter(Boolean).join('\n\n');
}
