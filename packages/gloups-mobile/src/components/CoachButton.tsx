import { router } from 'expo-router';
import { Glass } from '@/components/Glass';
import { Sparkle } from '@/components/Sparkle';
import { Tap } from '@/components/Tap';
import { useTheme } from '@/theme/useTheme';

/** The coach, one glass circle away in the same corner of every tab. */
export function CoachButton() {
  const theme = useTheme();

  return (
    <Tap haptic onPress={() => router.push('/coach')} accessibilityLabel="Coach">
      <Glass
        interactive
        fallback={theme.color.card}
        style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}
      >
        {/* Long enough between two twinkles that it reads as alive, never as asking. */}
        <Sparkle size={22} color={theme.color.accentText} rest={4200} />
      </Glass>
    </Tap>
  );
}
