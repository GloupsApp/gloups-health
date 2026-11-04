import Constants from 'expo-constants';

export const PRIVACY_URL = `${(Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? 'http://localhost:3000'}/privacy`;
/** Apple's standard licence, which applies when an app publishes no terms of its own. */
export const TERMS_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
/** The address the privacy page gives. */
export const CONTACT_EMAIL = 'mioum@arouillard.fr';
