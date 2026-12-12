import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVerifyPanelPayload,
  VERIFY_COLOR,
  VERIFY_BUTTON_URL,
  VERIFY_IMAGE_URL
} from '../lib/panel.js';

test('el panel Verify conserva el color morado, el footer y el botón', () => {
  const payload = buildVerifyPanelPayload();
  const [embed] = payload.embeds;
  const [row] = payload.components;
  const [button] = row.components;

  assert.equal(embed.color, VERIFY_COLOR);
  assert.equal(embed.footer.text, 'Powered by Crhonus');
  assert.equal(embed.image.url, VERIFY_IMAGE_URL);
  assert.equal(button.type, 2);
  assert.equal(button.style, 5);
  assert.equal(button.label, 'Verify');
  assert.equal(button.url, VERIFY_BUTTON_URL);
  assert.doesNotMatch(JSON.stringify(payload), /blacklist/i);
});
