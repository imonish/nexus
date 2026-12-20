import { Redirect } from 'expo-router';

/**
 * Entry route ("/"). The root layout only makes it reachable once the phone
 * is paired and has a PIN; before that, "/" falls through to the pairing screen.
 */
export default function Index() {
  return <Redirect href="/home" />;
}
