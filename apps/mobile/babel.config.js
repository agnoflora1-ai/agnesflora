const path = require("path");

module.exports = function (api) {
  api.cache(true);
  const expoDir = path.dirname(require.resolve("expo/package.json", { paths: [__dirname] }));
  return {
    presets: [require.resolve("babel-preset-expo", { paths: [__dirname, expoDir] })],
    plugins: [require.resolve("react-native-reanimated/plugin", { paths: [__dirname] })],
  };
};
