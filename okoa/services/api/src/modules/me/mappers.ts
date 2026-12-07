import type { UserDTO, VehicleDTO } from '@okoa/shared';
import type { User, Vehicle } from '../../db/schema';

export function toUserDTO(u: User): UserDTO {
  return {
    id: u.id,
    phone: u.phone,
    fullName: u.fullName,
    email: u.email,
    createdAt: u.createdAt.toISOString(),
  };
}

export function toVehicleDTO(v: Vehicle): VehicleDTO {
  return {
    id: v.id,
    make: v.make,
    model: v.model,
    year: v.year,
    plate: v.plate,
    color: v.color,
    vehicleClass: v.vehicleClass,
    isDefault: v.isDefault,
  };
}
