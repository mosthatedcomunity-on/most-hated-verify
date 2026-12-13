import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STAFF_ROLE_ID,
  buildCommands,
  buildEmbed,
  isStaffMember,
  optionMap,
  parseColor,
  sanitizeFilename,
  validateVideoAttachment
} from '../lib/commands.js';

test('registra /sendembed, /sendvideo, /ticketpanel y /bypass', () => {
  const commands = buildCommands();
  assert.deepEqual(
    commands.map((command) => command.name),
    ['sendembed', 'sendvideo', 'ticketpanel', 'bypass']
  );
  assert.equal(commands[0].options.find((option) => option.name === 'canal').required, true);
  assert.equal(commands[1].options.find((option) => option.name === 'video').required, true);
  assert.equal(commands[2].options.length, 0);
  assert.equal(commands[3].options.find((option) => option.name === 'usuario').required, true);
  assert.deepEqual(
    commands[3].options.find((option) => option.name === 'accion').choices.map((choice) => choice.value),
    ['dar', 'quitar']
  );
});

test('solo el rol de staff puede usar los comandos', () => {
  assert.equal(isStaffMember({ roles: [STAFF_ROLE_ID] }), true);
  assert.equal(isStaffMember({ roles: ['otro-rol'] }), false);
  assert.equal(isStaffMember({}), false);
});

test('parsea colores hexadecimales', () => {
  assert.equal(parseColor('#9B4DFF'), 0x9b4dff);
  assert.equal(parseColor('0xff1a3c'), 0xff1a3c);
  assert.equal(parseColor('ff1a3c'), 0xff1a3c);
  assert.equal(parseColor('no-es-un-color'), 0x9b4dff);
});

test('lee las opciones de la interacción', () => {
  const values = optionMap([
    { name: 'titulo', value: 'Hola' },
    { name: 'canal', value: 'canal1' }
  ]);

  assert.deepEqual(values, { titulo: 'Hola', canal: 'canal1' });
});

test('valida el vídeo adjunto', () => {
  assert.equal(validateVideoAttachment({ filename: 'clip.mp4', size: 1024 }), null);
  assert.match(validateVideoAttachment({ filename: 'clip.txt', content_type: 'text/plain', size: 1024 }), /no es un vídeo/);
  assert.match(validateVideoAttachment(null), /Adjunta un vídeo/);
});

test('construye el embed con imagen adjunta', () => {
  const embed = buildEmbed({
    titulo: 'Anuncio',
    descripcion: 'Contenido',
    color: '#9B4DFF',
    footer: 'Powered by Crhonus'
  }, { filename: 'imagen.png' });

  assert.equal(embed.title, 'Anuncio');
  assert.equal(embed.color, 0x9b4dff);
  assert.equal(embed.image.url, 'attachment://imagen.png');
  assert.equal(embed.footer.text, 'Powered by Crhonus');
});

test('limpia nombres de archivo', () => {
  assert.equal(sanitizeFilename('../clip final.mp4'), 'clip_final.mp4');
});
