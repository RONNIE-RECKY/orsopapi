import { PhoneEntryScreen } from '@okoa/mobile';
import { router } from 'expo-router';

export default function Phone() {
  return (
    <PhoneEntryScreen
      title="What’s your number?"
      subtitle="We use it to sign you in and so your mechanic can reach you."
      onCodeSent={(phone, devCode) => router.push({ pathname: '/verify', params: { phone, devCode } })}
    />
  );
}
