export const VERIFY_PANEL_CHANNEL_ID = '1504944705920696471';
export const VERIFY_PANEL_MESSAGE_ID = '1580771980024614963';
export const VERIFY_BUTTON_URL = 'https://most-hated-verify.fadehost.app/';
export const VERIFY_IMAGE_URL = 'https://pub-db80dcc50c20428991354122e7a058e4.r2.dev/b79806b0-9c4e-417e-a7eb-a00b91d7acf6';
export const VERIFY_GUILD_ICON_URL = 'https://cdn.discordapp.com/icons/1496871517471113227/b33acc164327a264039aaaec7f4eb698.png?size=128';
export const VERIFY_COLOR = 0x9b4dff;

export function buildVerifyPanelPayload() {
  return {
    content: '',
    embeds: [
      {
        author: {
          name: 'Most Hated • Verification',
          icon_url: VERIFY_GUILD_ICON_URL
        },
        title: 'Verificación de acceso',
        description: [
          'Bienvenido a **𝐌𝐇 ▸ 𝐌𝐨𝐬𝐭 𝐇𝐚𝐭𝐝**.',
          '',
          'Verifica tu cuenta con Discord para desbloquear todos los canales del servidor. El proceso es rápido, seguro y automático.',
          '',
          '**¿Cómo verificarme?**',
          '> **1.** Pulsa el botón **Verify**.',
          '> **2.** Autoriza el acceso con tu cuenta de Discord.',
          '> **3.** Recibe tu rol y entra al servidor.',
          '',
          'Si necesitas ayuda, contacta con el staff.'
        ].join('\n'),
        color: VERIFY_COLOR,
        fields: [
          { name: 'Acceso', value: 'Todos los canales', inline: true },
          { name: 'Método', value: 'Discord OAuth2', inline: true },
          { name: 'Tiempo', value: 'Menos de 1 minuto', inline: true }
        ],
        image: { url: VERIFY_IMAGE_URL },
        footer: { text: 'Powered by Crhonus' },
        timestamp: new Date().toISOString()
      }
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 5,
            label: 'Verify',
            emoji: { name: '✅' },
            url: VERIFY_BUTTON_URL
          }
        ]
      }
    ],
    allowed_mentions: { parse: [] }
  };
}
