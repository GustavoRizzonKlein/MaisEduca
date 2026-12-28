const fs = require('fs');

/**
 * Complementa o app.json com o que depende do ambiente.
 *
 * google-services.json (Firebase/FCM, necessário para push no Android):
 * - no EAS Build vem da variável de ambiente do tipo arquivo GOOGLE_SERVICES_JSON;
 * - localmente, se existir ./google-services.json, ele é usado.
 * Sem nenhum dos dois o app compila normalmente, só não recebe push no Android.
 */
module.exports = ({ config }) => {
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ?? (fs.existsSync('./google-services.json') ? './google-services.json' : undefined);

  return {
    ...config,
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
};
