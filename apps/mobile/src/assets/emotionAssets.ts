import type { ImageSourcePropType } from 'react-native';
import type { EmotionKey } from './placeholderSpec';

export const EMOTION_ASSETS: Record<EmotionKey, ImageSourcePropType> = {
  joy: require('../../assets/emotions/joy.png'),
  excited: require('../../assets/emotions/excited.png'),
  missing: require('../../assets/emotions/missing.png'),
  calm: require('../../assets/emotions/calm.png'),
  expecting: require('../../assets/emotions/expecting.png'),
  cozy: require('../../assets/emotions/cozy.png'),
  tired: require('../../assets/emotions/tired.png'),
  sad: require('../../assets/emotions/sad.png'),
  heartbroken: require('../../assets/emotions/heartbroken.png'),
  anxious: require('../../assets/emotions/anxious.png'),
  angry: require('../../assets/emotions/angry.png'),
  confused: require('../../assets/emotions/confused.png'),
};
