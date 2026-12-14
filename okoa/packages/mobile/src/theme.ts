import { Platform, type TextStyle, type ViewStyle } from 'react-native';

export const colors = {
  ink: '#101828',
  inkSoft: '#344054',
  muted: '#667085',
  subtle: '#98A2B3',
  line: '#EAECF0',
  lineStrong: '#D0D5DD',
  canvas: '#F4F7F5',
  surface: '#FFFFFF',

  brand: '#0A7A4B',
  brandPressed: '#08653E',
  brandSoft: '#E8F6EE',
  /** Lighter greens for illustrations and highlights, never for text on white. */
  brandBright: '#2BC17A',
  brandMint: '#BFEBD3',

  /** Warm accent for ratings, "cheapest" and other things worth a second look. */
  accent: '#F5B400',
  accentSoft: '#FFF6D9',

  night: '#0A2A1D',
  nightSoft: '#123D2B',

  success: '#079455',
  successSoft: '#E7F8EF',
  warning: '#DC6803',
  warningSoft: '#FEF4E6',
  danger: '#D92D20',
  dangerSoft: '#FEECEB',
  info: '#1570EF',
  infoSoft: '#EAF2FF',
} as const;

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;

const family = Platform.select({ ios: 'System', android: 'sans-serif', default: 'System' });
const familyMedium = Platform.select({ android: 'sans-serif-medium', default: family });

export const type = {
  display: { fontFamily: family, fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.4 },
  title: { fontFamily: family, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  heading: { fontFamily: familyMedium, fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontFamily: family, fontSize: 15, lineHeight: 21, fontWeight: '400' },
  bodyStrong: { fontFamily: familyMedium, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  caption: { fontFamily: family, fontSize: 13, lineHeight: 18, fontWeight: '400' },
  label: { fontFamily: familyMedium, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  micro: { fontFamily: familyMedium, fontSize: 11, lineHeight: 14, fontWeight: '600', letterSpacing: 0.4 },
} satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof type;

export const shadow = {
  card: Platform.select<ViewStyle>({
    ios: { shadowColor: '#101828', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
    android: { elevation: 2 },
    default: { boxShadow: '0 4px 12px rgba(16, 24, 40, 0.06)' },
  }),
  raised: Platform.select<ViewStyle>({
    ios: { shadowColor: '#101828', shadowOpacity: 0.12, shadowRadius: 24, shadowOffset: { width: 0, height: 8 } },
    android: { elevation: 8 },
    default: { boxShadow: '0 8px 24px rgba(16, 24, 40, 0.12)' },
  }),
};

export const hitSlop = { top: 8, bottom: 8, left: 8, right: 8 };
