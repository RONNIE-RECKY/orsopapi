/**
 * Development data: an ops account plus a handful of verified businesses around
 * central Kampala so the apps have something to show. Safe to re-run.
 */
import { eq } from 'drizzle-orm';
import { hashPassword } from '../lib/crypto';
import { createDatabase } from './client';
import { providers, staff, users } from './schema';
import type { ProviderType } from '@okoa/shared';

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
    const existing = await db.query.providers.findFirst({ where: eq(providers.ownerId, owner!.id) });
    if (existing) continue;

    await db.insert(providers).values({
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
      offersMobileService: b.type !== 'spare_parts',
      fuelPrices: b.fuel ?? null,
      ratingAvg: b.rating,
      ratingCount: b.count,
      jobsCompleted: Math.round(b.count * 1.4),
      submittedAt: new Date(),
      reviewedAt: new Date(),
    });
  }

  console.log(`Seeded ${businesses.length} businesses. Admin login: ${adminEmail}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
