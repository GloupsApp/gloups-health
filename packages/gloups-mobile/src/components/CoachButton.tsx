import { router } from 'expo-router';
import { Glass } from '@/components/Glass';
import { GloupMark } from '@/components/GloupMark';
import { Tap } from '@/components/Tap';
import { useTheme } from '@/theme/useTheme';

/** The coach, its face in a glass circle in the same corner of every tab. */
export function CoachButton() {
  const theme = useTheme();

  return (
    <Tap haptic onPress={() => router.push('/coach')} accessibilityLabel="Coach">
      <Glass
        interactive
        fallback={theme.color.card}
        style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}
      >
        <GloupMark size={30} />
      </Glass>
    </Tap>
  );
}
