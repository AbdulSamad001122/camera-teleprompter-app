// The preview (development) app has its own ID, name and icon colour, so it can
// sit next to the final app on one phone. eas.json sets APP_VARIANT for it;
// everything else, including the GitHub build, gets the final app from app.json.
const isDevelopment = process.env.APP_VARIANT === 'development';

const DEV_ID = 'com.telepromptercam.app.dev';

module.exports = ({ config }) => {
  if (!isDevelopment) {
    return {
      ...config,
      // Without this the final app also claims Metro's QR link, and Android
      // would ask which of the two apps should open it.
      plugins: config.plugins.map((plugin) =>
        plugin === 'expo-dev-client' ? ['expo-dev-client', { addGeneratedScheme: false }] : plugin,
      ),
    };
  }

  // The green background image would cover the preview's own colour.
  const adaptiveIcon = { ...config.android.adaptiveIcon, backgroundImage: undefined };
  return {
    ...config,
    name: 'Teleprompter Dev',
    scheme: `${config.scheme}-dev`,
    ios: { ...config.ios, bundleIdentifier: DEV_ID },
    android: {
      ...config.android,
      package: DEV_ID,
      adaptiveIcon: { ...adaptiveIcon, backgroundColor: '#B45309' },
    },
  };
};
