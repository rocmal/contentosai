/**
 * Who an ad set reaches, built into Meta's targeting spec (basic-targeting reference, v27.0). Locations come from
 * Meta's own location search, so each carries Meta's key. Placements are left out on purpose: that leaves them on
 * Advantage+ placements, which Meta recommends and the Aradhya ads plan uses.
 */
export const LOCATION_TYPES = ['country', 'region', 'city'] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

export interface AudienceLocation {
  /** Meta's key from /search?type=adgeolocation: a country code such as "IN", or a number for regions and cities. */
  key: string;
  type: LocationType;
  name: string;
  /** Cities only: the area around the city, 17 to 80 km (Meta's limits). */
  radiusKm?: number;
}

export interface AudienceInterest {
  id: string;
  name: string;
}

export interface AudienceInput {
  locations: AudienceLocation[];
  ageMin: number;
  ageMax: number;
  interests: AudienceInterest[];
  /** Advantage+ audience: Meta may reach people beyond the age range and interests, which become suggestions. */
  advantageAudience: boolean;
}

export const CITY_RADIUS_KM = { min: 17, max: 80, default: 25 } as const;
/** Ads for businesses: Meta's own floor is 13, Lumora keeps to adults. Meta's ceiling is 65 ("65+"). */
export const AUDIENCE_AGE = { min: 18, max: 65 } as const;
/** With Advantage+ audience on, the minimum age is the only age limit Meta keeps, and only up to 25; the age range
 * the person chose then works as a suggestion. */
export const ADVANTAGE_MIN_AGE_LIMIT = 25;

/** Why the audience cannot be used, in words for the person; null when it is fine. */
export function audienceProblem(input: AudienceInput): string | null {
  if (input.locations.length === 0) return 'Choose at least one place to show the ads in.';
  if (input.ageMin < AUDIENCE_AGE.min || input.ageMax > AUDIENCE_AGE.max) {
    return `Ages must be between ${AUDIENCE_AGE.min} and ${AUDIENCE_AGE.max}.`;
  }
  if (input.ageMin > input.ageMax) return 'The minimum age is above the maximum age.';
  const badRadius = input.locations.find(
    (location) =>
      location.type === 'city' &&
      location.radiusKm !== undefined &&
      (location.radiusKm < CITY_RADIUS_KM.min || location.radiusKm > CITY_RADIUS_KM.max),
  );
  if (badRadius) {
    return `The area around ${badRadius.name} must be ${CITY_RADIUS_KM.min} to ${CITY_RADIUS_KM.max} km.`;
  }
  return null;
}

/** Meta's targeting spec for an ad set. targeting_automation.advantage_audience is always sent, 0 or 1. */
export function buildTargeting(input: AudienceInput): Record<string, unknown> {
  const countries = input.locations.filter((l) => l.type === 'country').map((l) => l.key);
  const regions = input.locations.filter((l) => l.type === 'region').map((l) => ({ key: l.key }));
  const cities = input.locations
    .filter((l) => l.type === 'city')
    .map((l) => ({
      key: l.key,
      radius: l.radiusKm ?? CITY_RADIUS_KM.default,
      distance_unit: 'kilometer',
    }));

  const geoLocations: Record<string, unknown> = {};
  if (countries.length > 0) geoLocations.countries = countries;
  if (regions.length > 0) geoLocations.regions = regions;
  if (cities.length > 0) geoLocations.cities = cities;

  const targeting: Record<string, unknown> = {
    geo_locations: geoLocations,
    targeting_automation: { advantage_audience: input.advantageAudience ? 1 : 0 },
  };

  if (input.advantageAudience) {
    targeting.age_min = Math.min(input.ageMin, ADVANTAGE_MIN_AGE_LIMIT);
  } else {
    targeting.age_min = input.ageMin;
    targeting.age_max = input.ageMax;
  }

  if (input.interests.length > 0) {
    targeting.flexible_spec = [
      { interests: input.interests.map((interest) => ({ id: interest.id, name: interest.name })) },
    ];
  }
  return targeting;
}
