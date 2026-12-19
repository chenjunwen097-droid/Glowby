import type { ReactNode } from 'react';
import { KeyboardProvider } from 'react-native-keyboard-controller';

export interface AppKeyboardProviderProps {
  children: ReactNode;
}

export function AppKeyboardProvider({ children }: AppKeyboardProviderProps) {
  return (
    <KeyboardProvider statusBarTranslucent navigationBarTranslucent preserveEdgeToEdge>
      {children}
    </KeyboardProvider>
  );
}
