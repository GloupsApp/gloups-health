import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasHealthConsent, recordHealthConsent } from './consent';

describe('health consent', () => {
  beforeEach(async () => {
    await AsyncStorage.multiRemove(['gloups.consent.health']);
  });

  it('starts without consent', async () => {
    expect(await hasHealthConsent()).toBe(false);
  });

  it('remembers consent once given', async () => {
    await recordHealthConsent();
    expect(await hasHealthConsent()).toBe(true);
  });

  it('is gone once storage is erased', async () => {
    await recordHealthConsent();
    await AsyncStorage.multiRemove(['gloups.consent.health']);
    expect(await hasHealthConsent()).toBe(false);
  });

  it('asks again after an older version', async () => {
    await AsyncStorage.setItem('gloups.consent.health', JSON.stringify({ version: 0 }));
    expect(await hasHealthConsent()).toBe(false);
  });

  it('asks again when the stored value is unreadable', async () => {
    await AsyncStorage.setItem('gloups.consent.health', 'yes');
    expect(await hasHealthConsent()).toBe(false);
  });
});
