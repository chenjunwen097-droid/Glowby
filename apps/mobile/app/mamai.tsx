import { useRouter } from 'expo-router';
import { Screen } from '../src/components/Screen';
import { MaMaiChatContent } from '../src/mamai';

/**
 * /mamai 麦麦私密对话页 (spec.md §2.3.9). Guests see the demo placeholder
 * preview and get the graceful login gate on send / preferences; unpaired
 * and paired users chat over real SSE.
 */
export default function MaMaiScreen() {
  const router = useRouter();
  return (
    <Screen safeAreaBottom>
      <MaMaiChatContent
        variant="page"
        onClose={() => router.back()}
        onOpenPreferences={() => {
          // TODO(FE-13): drop cast once /profile/mamai-settings exists for typedRoutes.
          router.push('/profile/mamai-settings' as never);
        }}
      />
    </Screen>
  );
}
