import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Tap } from './Tap';

jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));

describe('Tap', () => {
  beforeEach(() => jest.clearAllMocks());

  it('presses through to its handler, without a buzz by default', () => {
    const onPress = jest.fn();
    render(
      <Tap onPress={onPress} accessibilityLabel="Ajouter">
        <Text>+</Text>
      </Tap>,
    );
    fireEvent.press(screen.getByLabelText('Ajouter'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
  });

  it('buzzes when the action goes, if asked to', () => {
    render(
      <Tap onPress={jest.fn()} haptic accessibilityLabel="Ajouter">
        <Text>+</Text>
      </Tap>,
    );
    fireEvent.press(screen.getByLabelText('Ajouter'));
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
  });

  it('does nothing while disabled', () => {
    const onPress = jest.fn();
    render(
      <Tap onPress={onPress} disabled accessibilityLabel="Ajouter">
        <Text>+</Text>
      </Tap>,
    );
    fireEvent.press(screen.getByLabelText('Ajouter'));
    expect(onPress).not.toHaveBeenCalled();
  });
});
