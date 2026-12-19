import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Compass, Home, MessageCircle, User, type LucideIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeMode, useThemeTokens } from '../theme';
import { GlassSurface } from './GlassSurface';

const TAB_ICONS: Record<string, LucideIcon> = {
  index: Home,
  explore: Compass,
  messages: MessageCircle,
  profile: User,
};

export interface FloatingTabRoute {
  key: string;
  name: string;
}

export interface FloatingTabBarProps {
  state: {
    index: number;
    routes: FloatingTabRoute[];
  };
  descriptors: Record<
    string,
    {
      options: {
        title?: string;
        tabBarLabel?: unknown;
      };
    }
  >;
  navigation?: {
    emit: (event: {
      type: 'tabPress';
      target: string;
      canPreventDefault: boolean;
    }) => { defaultPrevented: boolean };
    navigate: (name: string) => void;
  };
  emitter?: {
    emit: (event: {
      type: 'tabPress';
      target: string;
      canPreventDefault: true;
    }) => { defaultPrevented: boolean };
  };
  navigateToTab?: (routeKey: string) => void;
}

/**
 * Floating Surface L2 pill tab bar (`spec.md` §2.3.1): 68dp height, 32dp radius, max 408dp width.
 */
export function FloatingTabBar({
  state,
  descriptors,
  navigation,
  emitter,
  navigateToTab,
}: FloatingTabBarProps) {
  const insets = useSafeAreaInsets();
  const mode = useThemeMode();
  const isDark = mode === 'dark';
  const tokens = useThemeTokens(mode);
  const [barWidth, setBarWidth] = useState(0);
  const translateX = useRef(new Animated.Value(0)).current;

  const routeCount = Math.max(1, state.routes.length);
  // `onLayout` measures the inner `row` (already inset by `pillContent` padding: 6),
  // so dividing `barWidth` directly keeps the active pill centered under each tab.
  const tabWidth = barWidth > 0 ? barWidth / routeCount : 0;

  useEffect(() => {
    if (tabWidth <= 0) {
      return;
    }
    Animated.spring(translateX, {
      toValue: state.index * tabWidth,
      useNativeDriver: true,
      damping: 18,
      stiffness: 220,
      mass: 0.9,
    }).start();
  }, [state.index, tabWidth, translateX]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (nextWidth !== barWidth) {
      setBarWidth(nextWidth);
    }
  };

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        {
          bottom: Math.max(insets.bottom, 0) + 10,
        },
      ]}
    >
      <GlassSurface
        level="L2"
        borderRadius={32}
        hasExplicitHeight
        style={styles.pillOuter}
        contentStyle={styles.pillContent}
      >
        <View style={styles.row} onLayout={handleLayout}>
          {tabWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.activePillWrap,
                {
                  width: tabWidth,
                  transform: [{ translateX }],
                },
              ]}
            >
              <LinearGradient
                colors={tokens.tabBarActiveGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={styles.activeIconPill}
              />
            </Animated.View>
          ) : null}
          {state.routes.map((route, index) => {
            const focused = state.index === index;
            const descriptor = descriptors[route.key];
            const rawLabel = descriptor?.options.tabBarLabel ?? descriptor?.options.title ?? route.name;
            const label = typeof rawLabel === 'string' ? rawLabel : route.name;

            const onPress = () => {
              const event = navigation
                ? navigation.emit({
                    type: 'tabPress',
                    target: route.key,
                    canPreventDefault: true,
                  })
                : emitter?.emit({
                    type: 'tabPress',
                    target: route.key,
                    canPreventDefault: true,
                  });
              if (!focused && !event?.defaultPrevented) {
                if (navigateToTab) {
                  navigateToTab(route.key);
                } else {
                  navigation?.navigate(route.name);
                }
              }
            };

            const Icon = TAB_ICONS[route.name] ?? Home;
            const iconTint = focused
              ? isDark
                ? '#FFFDF9'
                : tokens.textAccent
              : isDark
                ? 'rgba(235,218,198,0.48)'
                : tokens.textSecondary;
            const labelTint = focused
              ? isDark
                ? '#F5DEC0'
                : tokens.textAccent
              : isDark
                ? 'rgba(235,218,198,0.48)'
                : tokens.textSecondary;
            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                onPress={onPress}
                style={styles.tabItem}
              >
                <View style={styles.iconSlot}>
                  <Icon size={20} color={iconTint} strokeWidth={focused ? 2.2 : 1.8} />
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabLabel,
                    {
                      color: labelTint,
                      fontWeight: focused ? '600' : '500',
                    },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  pillOuter: {
    width: '100%',
    maxWidth: 408,
    height: 68,
  },
  pillContent: {
    padding: 6,
    justifyContent: 'center',
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  activePillWrap: {
    position: 'absolute',
    top: 4,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeIconPill: {
    width: 52,
    height: 32,
    borderRadius: 16,
  },
  tabItem: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconSlot: {
    width: 52,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: 0.2,
  },
});
