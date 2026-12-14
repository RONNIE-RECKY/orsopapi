/**
 * Development data: an ops account plus a handful of verified businesses around
 * central Kampala so the apps have something to show. Safe to re-run.
 */
import type { CatalogItemInput, FuelType, ProviderType, RateCard } from '@okoa/shared';
import { eq } from 'drizzle-orm';
import { hashPassword } from '../lib/crypto';
import { createDatabase } from './client';
import { catalogItems, providers, staff, users } from './schema';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed a production database');

const { db, pool } = createDatabase(url);

const adminEmail = (process.env.ADMIN_EMAIL ?? 'ops@example.com').toLowerCase();
const adminPassword = process.env.ADMIN_PASSWORD ?? 'change-me-please';

const businesses: {
  phone: string;
  type: ProviderType;
  name: string;
  owner: string;
  address: string;
  lat: number;
  lng: number;
  services: string[];
  hours: string;
  rating: number;
  count: number;
  fuel?: { petrol: number; diesel: number };
  outOfStock?: FuelType[];
  /** Drives out to customers. Defaults to yes for everyone but shops and washing bays. */
  mobile?: boolean;
  rates: RateCard;
  catalog?: Omit<CatalogItemInput, 'photoKey' | 'isActive'>[];
}[] = [
  {
    phone: '+256700100001',
    type: 'mechanic',
    name: 'Nsambya Auto Clinic',
    owner: 'Joseph Kato',
    address: 'Nsambya Rd, Kampala',
    lat: 0.3009,
    lng: 32.5849,
    services: ['Diagnostics', 'Engine repair', 'Brakes'],
    hours: 'Mon–Sat 7:30–19:00',
    rating: 4.7,
    count: 132,
    rates: {
      diagnosis: 30_000,
      jumpStart: 25_000,
      batteryReplacement: 360_000,
      punctureRepair: 20_000,
      wheelChange: 20_000,
    },
    catalog: [
      {
        kind: 'service',
        category: 'servicing',
        name: 'Minor service (oil, oil filter, air filter)',
        price: 180_000,
        durationMinutes: 90,
        description: 'Engine oil and filters for saloons and small SUVs. Oil included.',
      },
      { kind: 'service', category: 'diagnostics', name: 'Computer diagnosis', price: 50_000, durationMinutes: 45 },
      {
        kind: 'service',
        category: 'repairs',
        name: 'Brake pads fitting (per axle)',
        price: 40_000,
        durationMinutes: 60,
        description: 'Labour only. Bring your pads or buy them from us.',
      },
    ],
  },
  {
    phone: '+256700100002',
    type: 'mechanic',
    name: 'Kisementi Motors',
    owner: 'Grace Namusoke',
    address: 'Kisementi, Kololo',
    lat: 0.3328,
    lng: 32.5937,
    services: ['Servicing', 'Suspension', 'AC repair'],
    hours: 'Mon–Sat 8:00–18:00',
    rating: 4.5,
    count: 88,
    rates: { diagnosis: 35_000, jumpStart: 30_000, punctureRepair: 20_000 },
    catalog: [
      { kind: 'service', category: 'ac_service', name: 'AC regas and leak test', price: 150_000, durationMinutes: 120 },
      {
        kind: 'service',
        category: 'servicing',
        name: 'Full service',
        price: 350_000,
        durationMinutes: 240,
        description: 'Oil, all filters, plugs, brake check and a 30-point inspection.',
      },
    ],
  },
  {
    phone: '+256700100003',
    type: 'tow_operator',
    name: 'Northern Bypass Recovery',
    owner: 'Isaac Mugisha',
    address: 'Bwaise, Northern Bypass',
    lat: 0.3527,
    lng: 32.5622,
    services: ['Flatbed', 'Accident recovery'],
    hours: '24 hours',
    rating: 4.6,
    count: 57,
    rates: { towBase: 150_000, towPerKm: 5_000 },
  },
  {
    phone: '+256700100004',
    type: 'tow_operator',
    name: 'Entebbe Road Towing',
    owner: 'Ruth Achieng',
    address: 'Kibuye roundabout',
    lat: 0.2953,
    lng: 32.5731,
    services: ['Wheel-lift', 'Heavy vehicles'],
    hours: '24 hours',
    rating: 4.3,
    count: 41,
    rates: { towBase: 130_000, towPerKm: 5_500 },
  },
  {
    phone: '+256700100005',
    type: 'fuel_station',
    name: 'Wandegeya Fuel Point',
    owner: 'Moses Ssebunya',
    address: 'Bombo Rd, Wandegeya',
    lat: 0.3311,
    lng: 32.5728,
    services: ['Petrol', 'Diesel', 'Fuel delivery', 'Shop'],
    hours: '24 hours',
    rating: 4.4,
    count: 210,
    fuel: { petrol: 5150, diesel: 4950 },
    rates: { fuelDelivery: 8_000, fuelDeliveryPerKm: 1_500, orderDelivery: 10_000 },
    catalog: [
      {
        kind: 'part',
        category: 'filters_fluids',
        name: 'Engine oil 10W-40, 4 L',
        brand: 'Total',
        condition: 'new',
        price: 95_000,
        stock: 24,
      },
      { kind: 'service', category: 'car_wash', name: 'Body wash and vacuum', price: 15_000, durationMinutes: 30 },
    ],
  },
  {
    phone: '+256700100006',
    type: 'fuel_station',
    name: 'Lugogo Service Station',
    owner: 'Sarah Nakato',
    address: 'Jinja Rd, Lugogo',
    lat: 0.3236,
    lng: 32.6039,
    services: ['Petrol', 'Diesel', 'Car wash', 'Tyre pressure'],
    hours: '6:00–23:00',
    rating: 4.2,
    count: 164,
    fuel: { petrol: 5100, diesel: 4900 },
    outOfStock: ['diesel'],
    rates: { fuelDelivery: 10_000, fuelDeliveryPerKm: 1_000 },
    catalog: [
      {
        kind: 'service',
        category: 'car_wash',
        name: 'Full valet',
        price: 60_000,
        durationMinutes: 120,
        description: 'Wash, wax, interior shampoo and engine bay.',
      },
      { kind: 'service', category: 'tyre_services', name: 'Wheel alignment', price: 40_000, durationMinutes: 40 },
    ],
  },
  {
    phone: '+256700100007',
    type: 'spare_parts',
    name: 'Kisenyi Genuine Spares',
    owner: 'Hassan Lubega',
    address: 'Kisenyi, Kampala',
    lat: 0.3122,
    lng: 32.5689,
    services: ['Genuine parts', 'Used parts', 'Batteries'],
    hours: 'Mon–Sat 8:00–19:00',
    rating: 4.6,
    count: 75,
    rates: { orderDelivery: 10_000 },
    catalog: [
      {
        kind: 'part',
        category: 'brakes',
        name: 'Brake pads, front',
        brand: 'Bosch',
        condition: 'new',
        price: 85_000,
        fittingPrice: 30_000,
        stock: 12,
        vehicleFit: 'Toyota Premio, Allion 2007–2016',
      },
      {
        kind: 'part',
        category: 'batteries',
        name: 'Battery N50 12V',
        brand: 'Chloride Exide',
        condition: 'new',
        price: 340_000,
        fittingPrice: 10_000,
        stock: 6,
        vehicleFit: 'Most saloons and small SUVs',
      },
      {
        kind: 'part',
        category: 'filters_fluids',
        name: 'Oil filter',
        brand: 'Toyota Genuine',
        condition: 'new',
        price: 18_000,
        stock: 40,
        vehicleFit: 'Toyota 1NZ, 2NZ, 1ZZ engines',
      },
      {
        kind: 'part',
        category: 'suspension',
        name: 'Shock absorbers, front pair',
        brand: 'KYB',
        condition: 'new',
        price: 420_000,
        fittingPrice: 80_000,
        stock: 2,
        vehicleFit: 'Toyota RAV4 2006–2012',
      },
      {
        kind: 'part',
        category: 'engine',
        name: 'Alternator',
        condition: 'used',
        price: 250_000,
        fittingPrice: 60_000,
        stock: 1,
        vehicleFit: 'Toyota Harrier 2004–2008',
        description: 'Tested, 3 months warranty.',
      },
    ],
  },
  {
    phone: '+256700100008',
    type: 'spare_parts',
    name: 'Katwe Parts Centre',
    owner: 'Brenda Akello',
    address: 'Katwe, Kampala',
    lat: 0.3021,
    lng: 32.5732,
    services: ['Body parts', 'Lubricants', 'Tyres'],
    hours: 'Mon–Sat 8:00–18:30',
    rating: 4.1,
    count: 39,
    rates: { orderDelivery: 8_000 },
    catalog: [
      {
        kind: 'part',
        category: 'body_glass',
        name: 'Side mirror, left',
        condition: 'used',
        price: 120_000,
        stock: 3,
        vehicleFit: 'Toyota Noah 2008–2013',
      },
      {
        kind: 'part',
        category: 'tyres',
        name: 'Tyre 195/65 R15',
        brand: 'Dunlop',
        condition: 'new',
        price: 280_000,
        fittingPrice: 15_000,
        stock: 16,
      },
      {
        kind: 'part',
        category: 'cooling',
        name: 'Radiator',
        condition: 'refurbished',
        price: 300_000,
        stock: 2,
        vehicleFit: 'Toyota Corolla 2002–2007',
      },
      {
        kind: 'part',
        category: 'filters_fluids',
        name: 'Coolant 4 L',
        brand: 'Prestone',
        condition: 'new',
        price: 45_000,
        stock: 20,
      },
    ],
  },
  {
    phone: '+256700100009',
    type: 'tyre_service',
    name: 'Kabalagala Tyre Centre',
    owner: 'Peter Okello',
    address: 'Ggaba Rd, Kabalagala',
    lat: 0.2961,
    lng: 32.5977,
    services: ['Puncture repair', 'Balancing', 'New tyres'],
    hours: 'Daily 7:00–21:00',
    rating: 4.8,
    count: 96,
    rates: { diagnosis: 25_000, punctureRepair: 15_000, wheelChange: 15_000, orderDelivery: 10_000 },
    catalog: [
      {
        kind: 'part',
        category: 'tyres',
        name: 'Tyre 205/55 R16',
        brand: 'Bridgestone',
        condition: 'new',
        price: 360_000,
        fittingPrice: 10_000,
        stock: 8,
      },
      {
        kind: 'service',
        category: 'tyre_services',
        name: 'Wheel balancing (4 wheels)',
        price: 40_000,
        durationMinutes: 45,
      },
    ],
  },
  {
    phone: '+256700100010',
    type: 'auto_electrician',
    name: 'Ntinda Auto Electrics',
    owner: 'Daniel Waiswa',
    address: 'Ntinda, Kampala',
    lat: 0.3533,
    lng: 32.6155,
    services: ['Jump start', 'Battery replacement', 'Wiring'],
    hours: 'Mon–Sat 8:00–19:00',
    rating: 4.5,
    count: 63,
    rates: { diagnosis: 30_000, jumpStart: 20_000, batteryReplacement: 330_000 },
    catalog: [
      {
        kind: 'service',
        category: 'auto_electrical',
        name: 'Alternator and starter test',
        price: 30_000,
        durationMinutes: 30,
      },
      {
        kind: 'part',
        category: 'batteries',
        name: 'Battery N70 12V',
        brand: 'Chloride Exide',
        condition: 'new',
        price: 450_000,
        fittingPrice: 10_000,
        stock: 4,
        vehicleFit: 'Pickups, large SUVs and vans',
      },
    ],
  },
  {
    phone: '+256700100011',
    type: 'car_wash',
    name: 'Kololo Hand Car Wash',
    owner: 'Ivan Mugisha',
    address: 'Upper Kololo Terrace, Kampala',
    lat: 0.3335,
    lng: 32.5936,
    services: ['Body wash', 'Interior cleaning', 'Waxing'],
    hours: 'Daily 7:00–20:00',
    rating: 4.6,
    count: 88,
    rates: {},
    catalog: [
      { kind: 'service', category: 'car_wash', name: 'Body wash', price: 10_000, durationMinutes: 20 },
      {
        kind: 'service',
        category: 'car_wash',
        name: 'Full wash and vacuum',
        price: 20_000,
        durationMinutes: 40,
      },
      {
        kind: 'service',
        category: 'car_wash',
        name: 'Engine wash',
        price: 15_000,
        durationMinutes: 30,
        description: 'Degreased and rinsed with the battery covered.',
      },
    ],
  },
  {
    phone: '+256700100012',
    type: 'car_wash',
    name: 'Bugolobi Wash Bay',
    owner: 'Grace Atim',
    address: 'Luthuli Ave, Bugolobi',
    lat: 0.3176,
    lng: 32.6183,
    services: ['Body wash', 'Full wash', 'Mobile wash'],
    hours: 'Mon–Sat 6:30–19:30',
    rating: 4.3,
    count: 51,
    mobile: true,
    rates: {},
    catalog: [
      { kind: 'service', category: 'car_wash', name: 'Body wash', price: 8_000, durationMinutes: 20 },
      { kind: 'service', category: 'car_wash', name: 'Interior shampoo', price: 50_000, durationMinutes: 90 },
      {
        kind: 'service',
        category: 'car_wash',
        name: 'Wash at your home or office',
        price: 25_000,
        durationMinutes: 45,
        description: 'Within 5 km of Bugolobi. We bring the water.',
      },
    ],
  },
];

async function main() {
  await db
    .insert(staff)
    .values({ email: adminEmail, name: 'Operations', role: 'admin', passwordHash: await hashPassword(adminPassword) })
    .onConflictDoNothing();

  for (const b of businesses) {
    const [owner] = await db
      .insert(users)
      .values({ phone: b.phone, fullName: b.owner })
      .onConflictDoUpdate({ target: users.phone, set: { fullName: b.owner } })
      .returning();
    let provider = await db.query.providers.findFirst({ where: eq(providers.ownerId, owner!.id) });
    if (!provider) {
      const trialEndsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      [provider] = await db
        .insert(providers)
        .values({
          ownerId: owner!.id,
          type: b.type,
          status: 'approved',
          businessName: b.name,
          ownerName: b.owner,
          contactPhone: b.phone,
          whatsapp: b.phone,
          address: b.address,
          location: { lat: b.lat, lng: b.lng },
          liveLocation: { lat: b.lat, lng: b.lng },
          services: b.services,
          openingHours: b.hours,
          offersMobileService: b.mobile ?? !['spare_parts', 'car_wash'].includes(b.type),
          fuelPrices: b.fuel ?? null,
          fuelOutOfStock: b.outOfStock ?? [],
          rates: b.rates,
          ratingAvg: b.rating,
          ratingCount: b.count,
          jobsCompleted: Math.round(b.count * 1.4),
          submittedAt: new Date(),
          reviewedAt: new Date(),
          trialEndsAt,
          billingRenewsAt: trialEndsAt,
        })
        .returning();
    } else if (Object.keys(provider.rates ?? {}).length === 0 && Object.keys(b.rates).length > 0) {
      // Databases seeded before partners set their own prices.
      const trialEndsAt = provider.trialEndsAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await db
        .update(providers)
        .set({ rates: b.rates, trialEndsAt, billingRenewsAt: provider.billingRenewsAt ?? trialEndsAt })
        .where(eq(providers.id, provider.id));
    }

    const stocked = await db.query.catalogItems.findFirst({ where: eq(catalogItems.providerId, provider!.id) });
    if (!stocked && b.catalog?.length) {
      await db.insert(catalogItems).values(b.catalog.map((item) => ({ ...item, providerId: provider!.id })));
    }
  }

  console.log(`Seeded ${businesses.length} businesses. Admin login: ${adminEmail}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
