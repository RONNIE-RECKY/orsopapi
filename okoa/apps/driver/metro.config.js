const { getDefaultConfig } = require('expo/metro-config');

// Expo detects the npm workspace and watches the shared packages automatically.
module.exports = getDefaultConfig(__dirname);
