import { PhoneEntryScreen } from '@okoa/mobile';
import { router } from 'expo-router';

export default function Phone() {
  return (
    <PhoneEntryScreen
      title="Your business phone number"
      subtitle="Customers and our verification team will use it to reach you."
      onCodeSent={(phone, devCode) => router.push({ pathname: '/verify', params: { phone, devCode } })}
    />
  );
}
