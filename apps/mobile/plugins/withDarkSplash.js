const { withAndroidStyles } = require('@expo/config-plugins');

module.exports = function withDarkSplash(config) {
  return withAndroidStyles(config, (modConfig) => {
    const styles = modConfig.modResults.resources?.style ?? [];
    for (const style of styles) {
      if (style.$?.name === 'AppTheme') {
        style.$.parent = 'Theme.AppCompat.NoActionBar';
        style.item = style.item ?? [];
        const hasBg = style.item.some(
          (item) => item.$?.name === 'android:windowBackground',
        );
        if (!hasBg) {
          style.item.push({
            $: { name: 'android:windowBackground' },
            _: '@color/splashscreen_background',
          });
        }
      }
    }
    return modConfig;
  });
};
