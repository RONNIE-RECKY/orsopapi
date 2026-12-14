import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
import { colors } from '../theme';

/*
 * Flat vector drawings in the app palette. They scale to any width and add
 * nothing to the download beyond the code itself.
 */

/** A car broken down at the roadside and a mechanic’s van on its way. Drawn for the brand green. */
export function RoadsideScene({ width }: { width: number }) {
  return (
    <Svg width={width} height={(width * 220) / 360} viewBox="0 0 360 220">
      <Circle cx={300} cy={46} r={44} fill={colors.accent} opacity={0.16} />
      <Circle cx={300} cy={46} r={24} fill={colors.accent} />
      <Path
        d="M0 140 C 46 112 96 116 142 128 C 190 140 228 104 280 108 C 318 111 340 124 360 120 V220 H0Z"
        fill={colors.brandBright}
        opacity={0.32}
      />
      <G opacity={0.55}>
        <Path
          d="M48 136 L48 114 M48 120 L39 110 M48 118 L58 109"
          stroke={colors.nightSoft}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
        <Ellipse cx={48} cy={107} rx={24} ry={6.5} fill={colors.nightSoft} />
        <Ellipse cx={54} cy={102} rx={14} ry={4.5} fill={colors.nightSoft} />
      </G>
      <G opacity={0.45}>
        <Path
          d="M236 124 L236 106.4 M236 111.2 L228.8 103.2 M236 109.6 L244 102.4"
          stroke={colors.nightSoft}
          strokeWidth={1.9}
          strokeLinecap="round"
        />
        <Ellipse cx={236} cy={100.8} rx={19.2} ry={5.2} fill={colors.nightSoft} />
        <Ellipse cx={240.8} cy={96.8} rx={11.2} ry={3.6} fill={colors.nightSoft} />
      </G>
      <Path
        d="M0 160 C 70 142 130 146 190 156 C 250 166 300 146 360 152 V220 H0Z"
        fill={colors.brandMint}
        opacity={0.28}
      />
      <Rect x={0} y={176} width={360} height={44} fill={colors.night} opacity={0.55} />
      <Path
        d="M8 198 H40 M70 198 H102 M132 198 H164 M194 198 H226 M256 198 H288 M318 198 H350"
        stroke={'#fff'}
        strokeWidth={3}
        strokeLinecap="round"
        opacity={0.55}
      />
      <Path d="M26 186 L36 166 L46 186Z" fill={colors.accent} />
      <Path d="M31 182 L36 172 L41 182Z" fill={colors.night} opacity={0.35} />
      <Path
        d="M66 186 V170 Q66 162 74 160 L94 157 L110 142 Q114 138 121 138 L148 138 Q155 138 159 144 L168 157 Q182 160 184 168 V186Z"
        fill={'#fff'}
      />
      <Path d="M100 157 L113 145 Q115 143 119 143 L130 143 V157Z" fill={colors.brandMint} />
      <Path d="M135 143 H147 Q151 143 153 146 L160 157 H135Z" fill={colors.brandMint} />
      <Path d="M168 157 L186 136" stroke={'#fff'} strokeWidth={5} strokeLinecap="round" />
      <Circle cx={181} cy={170} r={3} fill={colors.accent} />
      <Circle cx={69} cy={170} r={2.5} fill={colors.accent} />
      <Circle cx={92} cy={187} r={12} fill={colors.night} />
      <Circle cx={92} cy={187} r={4.5} fill={colors.brandSoft} />
      <Circle cx={160} cy={187} r={12} fill={colors.night} />
      <Circle cx={160} cy={187} r={4.5} fill={colors.brandSoft} />
      <Path
        d="M190 128 q-6 -8 0 -16 q6 -8 0 -16"
        stroke={'#fff'}
        strokeWidth={3}
        fill="none"
        strokeLinecap="round"
        opacity={0.6}
      />
      <Path
        d="M200 132 q-5 -7 0 -14 q5 -7 0 -14"
        stroke={'#fff'}
        strokeWidth={2.5}
        fill="none"
        strokeLinecap="round"
        opacity={0.4}
      />
      <Path
        d="M238 186 V162 Q238 155 245 153 L258 150 L267 135 Q270 130 277 130 H330 Q338 130 338 138 V186Z"
        fill={'#fff'}
      />
      <Path d="M261 151 L269 138 Q271 135 275 135 H286 V151Z" fill={colors.brandMint} />
      <Rect x={238} y={165} width={100} height={7} fill={colors.brandBright} />
      <Circle cx={314} cy={150} r={10} fill={colors.brand} />
      <Path
        d="M309.5 154.5 L316 148 M316 148 a3.2 3.2 0 1 1 2.5 -4.6 l-2.2 2.2 l1.6 1.6 l2.2 -2.2 a3.2 3.2 0 0 1 -4.1 3"
        stroke={'#fff'}
        strokeWidth={2}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Rect x={286} y={124} width={22} height={6} rx={3} fill={colors.accent} />
      <Circle cx={258} cy={187} r={12} fill={colors.night} />
      <Circle cx={258} cy={187} r={4.5} fill={colors.brandSoft} />
      <Circle cx={318} cy={187} r={12} fill={colors.night} />
      <Circle cx={318} cy={187} r={4.5} fill={colors.brandSoft} />
      <Path
        d="M344 146 H358 M348 158 H360 M342 170 H354"
        stroke={'#fff'}
        strokeWidth={3}
        strokeLinecap="round"
        opacity={0.5}
      />
    </Svg>
  );
}

/** A partner’s yard: garage, tow truck and fuel pump. Drawn for the night green. */
export function GarageScene({ width }: { width: number }) {
  return (
    <Svg width={width} height={(width * 220) / 360} viewBox="0 0 360 220">
      <Circle cx={64} cy={44} r={30} fill={colors.brandBright} opacity={0.12} />
      <Circle cx={64} cy={44} r={16} fill={colors.brandBright} opacity={0.5} />
      <Path d="M0 150 C 60 132 120 140 180 146 C 250 152 300 134 360 140 V220 H0Z" fill={colors.nightSoft} />
      <G opacity={0.6}>
        <Path
          d="M330 146 L330 126.2 M330 131.6 L321.9 122.6 M330 129.8 L339 121.7"
          stroke={colors.brand}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
        <Ellipse cx={330} cy={119.9} rx={21.6} ry={5.9} fill={colors.brand} />
        <Ellipse cx={335.4} cy={115.4} rx={12.6} ry={4} fill={colors.brand} />
      </G>
      <Rect x={0} y={182} width={360} height={38} fill={colors.nightSoft} />
      <Path
        d="M10 200 H42 M72 200 H104 M134 200 H166 M196 200 H228 M258 200 H290 M320 200 H352"
        stroke={'#fff'}
        strokeWidth={3}
        strokeLinecap="round"
        opacity={0.25}
      />
      <Path d="M112 84 L190 52 L268 84 V182 H112Z" fill={colors.brand} />
      <Path
        d="M104 88 L190 50 L276 88"
        stroke={colors.brandBright}
        strokeWidth={8}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Rect x={134} y={112} width={112} height={70} rx={4} fill={colors.night} />
      <Path d="M134 120 H246 M134 128 H246 M134 136 H246" stroke={colors.nightSoft} strokeWidth={3} />
      <Circle cx={190} cy={84} r={14} fill={'#fff'} />
      <Path
        d="M184.5 89.5 L192.5 81.5 M192.5 81.5 a4 4 0 1 1 3 -5.6 l-2.7 2.7 l2 2 l2.7 -2.7 a4 4 0 0 1 -5 3.6"
        stroke={colors.brand}
        strokeWidth={2.4}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M150 176 V160 Q150 154 156 153 L166 151 L174 141 Q177 138 182 138 H206 Q211 138 214 142 L221 151 Q230 153 230 160 V176Z"
        fill={'#fff'}
      />
      <Path d="M172 151 L178 144 Q180 142 183 142 H192 V151Z" fill={colors.brandMint} />
      <Path d="M196 142 H205 Q208 142 210 145 L214 151 H196Z" fill={colors.brandMint} />
      <Circle cx={166} cy={177} r={8} fill={colors.nightSoft} />
      <Circle cx={214} cy={177} r={8} fill={colors.nightSoft} />
      <Rect x={290} y={118} width={30} height={64} rx={5} fill={'#fff'} />
      <Rect x={296} y={126} width={18} height={14} rx={2} fill={colors.brand} />
      <Rect x={296} y={146} width={18} height={4} rx={2} fill={colors.brandMint} />
      <Path
        d="M320 132 h8 q4 0 4 4 v26 q0 4 -4 4 h-2"
        stroke={'#fff'}
        strokeWidth={3}
        fill="none"
        strokeLinecap="round"
      />
      <Rect x={284} y={180} width={42} height={6} rx={3} fill={'#fff'} opacity={0.8} />
      <G transform="translate(18 0)">
        <Path
          d="M14 182 V158 Q14 152 20 152 H46 V138 Q46 134 50 134 H62 Q66 134 68 137 L76 150 Q80 152 80 158 V182Z"
          fill={'#fff'}
        />
        <Path d="M50 150 V139 H61 L67 150Z" fill={colors.brandMint} />
        <Path d="M14 152 L-4 128" stroke={colors.accent} strokeWidth={5} strokeLinecap="round" />
        <Path d="M-4 128 L-4 150" stroke={colors.accent} strokeWidth={2} strokeDasharray="3 3" />
        <Rect x={40} y={128} width={16} height={5} rx={2.5} fill={colors.accent} />
        <Rect x={14} y={164} width={66} height={5} fill={colors.brandBright} />
        <Circle cx={30} cy={184} r={11} fill={colors.night} />
        <Circle cx={30} cy={184} r={4} fill={colors.brandSoft} />
        <Circle cx={66} cy={184} r={11} fill={colors.night} />
        <Circle cx={66} cy={184} r={4} fill={colors.brandSoft} />
      </G>
    </Svg>
  );
}

/** A tyre and an oil can, for the parts and services shop. */
export function PartsArt({ width }: { width: number }) {
  return (
    <Svg width={width} height={(width * 80) / 120} viewBox="0 0 120 80">
      <Circle cx={34} cy={44} r={26} fill={colors.night} />
      <Circle cx={34} cy={44} r={14} fill={colors.brandMint} />
      <Circle cx={34} cy={44} r={5} fill={colors.brand} />
      <Path
        d="M34 18 V24 M34 64 V70 M8 44 H14 M54 44 H60 M16 26 L20 30 M48 58 L52 62 M16 62 L20 58 M48 30 L52 26"
        stroke={colors.nightSoft}
        strokeWidth={3}
        strokeLinecap="round"
      />
      <Rect x={70} y={30} width={34} height={40} rx={6} fill={colors.accent} />
      <Rect x={80} y={20} width={14} height={12} rx={3} fill={colors.accent} />
      <Path d="M94 26 h8 q4 0 4 4 v4" stroke={colors.accent} strokeWidth={4} fill="none" strokeLinecap="round" />
      <Rect x={76} y={44} width={22} height={12} rx={3} fill={'#fff'} opacity={0.85} />
      <Path d="M92 8 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2Z" fill={colors.brandBright} />
    </Svg>
  );
}

/** The map pin from the app icon, used where something is being located. */
export function LocatorPin({ size = 48 }: { size?: number }) {
  return (
    <Svg width={size} height={(size * 60) / 48} viewBox="0 0 48 60">
      <Ellipse cx={24} cy={56} rx={9} ry={3} fill={colors.night} opacity={0.3} />
      <Path
        d="M24 2 C12.4 2 3 11.2 3 22.6 C3 38 24 54 24 54 S45 38 45 22.6 C45 11.2 35.6 2 24 2Z"
        fill={colors.accent}
      />
      <Circle cx={24} cy={22} r={9} fill={'#fff'} />
      <Path d="M20 22 H28 M24 18 V26" stroke={colors.brand} strokeWidth={3} strokeLinecap="round" />
    </Svg>
  );
}

export type EmptyArtKind = 'activity' | 'orders' | 'jobs' | 'catalog' | 'map' | 'wallet';

function emptyArt(kind: EmptyArtKind) {
  switch (kind) {
    case 'activity':
      return (
        <>
          <Path
            d="M30 64 C 26 34 54 12 86 16 C 120 20 142 40 138 70 C 134 100 106 112 76 108 C 46 104 33 90 30 64Z"
            fill={colors.brandSoft}
          />
          <Rect x={56} y={24} width={56} height={74} rx={8} fill={'#fff'} stroke={colors.brandMint} strokeWidth={2} />
          <Rect x={70} y={18} width={28} height={12} rx={4} fill={colors.brand} />
          <Path
            d="M66 46 H102 M66 58 H96 M66 70 H100"
            stroke={colors.brandMint}
            strokeWidth={4}
            strokeLinecap="round"
          />
          <Circle cx={110} cy={88} r={16} fill={colors.brandBright} />
          <Path
            d="M103 88 L108 93 L117 83"
            stroke={'#fff'}
            strokeWidth={3.5}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx={40} cy={30} r={4} fill={colors.accent} />
          <Circle cx={134} cy={36} r={3} fill={colors.brandBright} opacity={0.6} />
        </>
      );
    case 'orders':
      return (
        <>
          <Path
            d="M30 64 C 26 34 54 12 86 16 C 120 20 142 40 138 70 C 134 100 106 112 76 108 C 46 104 33 90 30 64Z"
            fill={colors.brandSoft}
          />
          <Path
            d="M60 46 H108 L114 104 H54Z"
            fill={'#fff'}
            stroke={colors.brandMint}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <Path
            d="M72 52 V40 a12 12 0 0 1 24 0 V52"
            stroke={colors.brand}
            strokeWidth={4}
            fill="none"
            strokeLinecap="round"
          />
          <Circle cx={84} cy={78} r={12} fill={colors.brandBright} />
          <Circle cx={84} cy={78} r={4.5} fill={'#fff'} />
          <Path
            d="M84 62 V66 M84 90 V94 M68 78 H72 M96 78 H100"
            stroke={colors.brandBright}
            strokeWidth={4}
            strokeLinecap="round"
          />
          <Circle cx={126} cy={30} r={4} fill={colors.accent} />
          <Circle cx={38} cy={40} r={3} fill={colors.brandBright} opacity={0.6} />
        </>
      );
    case 'jobs':
      return (
        <>
          <Path
            d="M30 64 C 26 34 54 12 86 16 C 120 20 142 40 138 70 C 134 100 106 112 76 108 C 46 104 33 90 30 64Z"
            fill={colors.brandSoft}
          />
          <Rect x={44} y={56} width={80} height={46} rx={8} fill={colors.brand} />
          <Rect x={44} y={56} width={80} height={12} rx={6} fill={colors.brandBright} />
          <Path
            d="M68 56 V46 Q68 42 72 42 H96 Q100 42 100 46 V56"
            stroke={colors.nightSoft}
            strokeWidth={4}
            fill="none"
          />
          <Rect x={78} y={64} width={12} height={10} rx={3} fill={colors.accent} />
          <Circle cx={132} cy={34} r={4} fill={colors.accent} />
          <Circle cx={36} cy={44} r={3} fill={colors.brandBright} opacity={0.6} />
        </>
      );
    case 'catalog':
      return (
        <>
          <Path
            d="M30 64 C 26 34 54 12 86 16 C 120 20 142 40 138 70 C 134 100 106 112 76 108 C 46 104 33 90 30 64Z"
            fill={colors.brandSoft}
          />
          <Path d="M58 40 H92 L120 68 L94 94 L58 58Z" fill={colors.brandMint} transform="rotate(-8 88 66)" />
          <Path
            d="M52 34 H88 L118 64 L90 92 L52 54Z"
            fill={'#fff'}
            stroke={colors.brand}
            strokeWidth={3}
            strokeLinejoin="round"
          />
          <Circle cx={66} cy={48} r={5} fill={colors.brand} />
          <Path d="M78 62 H98 M84 72 H100" stroke={colors.brandBright} strokeWidth={4} strokeLinecap="round" />
          <Circle cx={132} cy={32} r={4} fill={colors.accent} />
          <Circle cx={40} cy={80} r={3} fill={colors.brandBright} opacity={0.6} />
        </>
      );
    case 'map':
      return (
        <>
          <Path
            d="M30 64 C 26 34 54 12 86 16 C 120 20 142 40 138 70 C 134 100 106 112 76 108 C 46 104 33 90 30 64Z"
            fill={colors.brandSoft}
          />
          <Path
            d="M40 40 L66 30 L100 40 L128 30 V88 L100 98 L66 88 L40 98Z"
            fill={'#fff'}
            stroke={colors.brandMint}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <Path d="M66 30 V88 M100 40 V98" stroke={colors.brandMint} strokeWidth={2} />
          <Path
            d="M48 76 C 62 60 76 78 90 62 S 114 54 122 46"
            stroke={colors.brandBright}
            strokeWidth={3}
            strokeDasharray="5 5"
            fill="none"
            strokeLinecap="round"
          />
          <Path
            d="M100 18 C93 18 88 23.5 88 30 C88 39 100 50 100 50 S112 39 112 30 C112 23.5 107 18 100 18Z"
            fill={colors.accent}
          />
          <Circle cx={100} cy={30} r={4.5} fill={'#fff'} />
        </>
      );
    case 'wallet':
      return (
        <>
          <Path
            d="M30 64 C 26 34 54 12 86 16 C 120 20 142 40 138 70 C 134 100 106 112 76 108 C 46 104 33 90 30 64Z"
            fill={colors.brandSoft}
          />
          <Rect x={46} y={40} width={76} height={56} rx={10} fill={colors.brand} />
          <Path d="M52 40 L98 24 Q104 22 106 28 L110 40" fill={colors.brandBright} />
          <Rect x={96} y={58} width={32} height={20} rx={6} fill={colors.brandBright} />
          <Circle cx={108} cy={68} r={4} fill={'#fff'} />
          <Circle cx={58} cy={100} r={9} fill={colors.accent} />
          <Circle cx={74} cy={104} r={7} fill={colors.accent} opacity={0.7} />
        </>
      );
  }
}

/** Small drawings for empty lists, on a soft green blob. */
export function EmptyArt({ kind, width = 168 }: { kind: EmptyArtKind; width?: number }) {
  return (
    <Svg width={width} height={(width * 124) / 168} viewBox="0 0 168 124">
      {emptyArt(kind)}
    </Svg>
  );
}
