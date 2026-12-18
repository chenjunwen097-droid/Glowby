// PROTOTYPE (#7) minimal baseline补齐: main 缺 babel 配置导致 Jest 无法解析 TS。
// FE-01 落地时应以其正式配置为准核对本文件（worklets plugin 必须放最后）。
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: ['react-native-worklets/plugin'],
  };
};
