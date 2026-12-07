import { OtpScreen } from '@okoa/mobile';
import { useLocalSearchParams } from 'expo-router';

export default function Verify() {
  const { phone, devCode } = useLocalSearchParams<{ phone: string; devCode?: string }>();
  // Navigation happens in the root layout once the session is stored.
  return <OtpScreen phone={phone} devCode={devCode} />;
}
