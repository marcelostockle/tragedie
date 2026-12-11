import {
  artistNames,
  normalizeName,
  type PublicArtist,
  type PublicDictionary,
  type PublicTrack,
} from "@tragedie/schema/browser";

/**
 * What an artist page shows, worked out from the tracks the hub lists. Pure, so it can be
 * tested with plain objects. Nothing here is stored: it is recomputed on every build.
 */

export interface ProfileTrack {
  track: PublicTrack;
  role?: string;
}

export interface ProfileTag {
  id: string;
  name: string;
  definition: string;
  /** Listed tracks that carry the tag. */
  count: number;
}

export interface ProfileFacet {
  id: string;
  name: string;
  tags: ProfileTag[];
}

export interface ProfileCoArtist {
  /** The name as credited on the first track that has it. */
  name: string;
  count: number;
  /** The hub this name belongs to, when there is one. */
  hub?: { id: string; name: string };
}

export interface ArtistProfile {
  tracks: ProfileTrack[];
  /** Listed tracks that carry at least one tag: the base the tag counts are read against. */
  taggedCount: number;
  /** Mean rating per dimension, only where at least one listed track is rated. */
  ratings: Record<string, number>;
  /** How many listed tracks were rated on each dimension. */
  ratedCounts: Record<string, number>;
  facets: ProfileFacet[];
  coFeatured: ProfileCoArtist[];
  /** Roles in use, most common first. */
  roles: { role: string; count: number }[];
}

export function buildProfile(
  artist: PublicArtist,
  hubs: PublicArtist[],
  tracks: PublicTrack[],
  dict: PublicDictionary,
  locale: string,
): ArtistProfile {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const listed: ProfileTrack[] = artist.tracks.flatMap((l) => {
    const track = byId.get(l.trackId);
    return track ? [{ track, ...(l.role ? { role: l.role } : {}) }] : [];
  });

  // Ratings: a dimension nobody rated stays out, never averaged in as 0.
  const sums: Record<string, number> = {};
  const ratedCounts: Record<string, number> = {};
  for (const { track } of listed)
    for (const [dim, v] of Object.entries(track.ratings)) {
      sums[dim] = (sums[dim] ?? 0) + v;
      ratedCounts[dim] = (ratedCounts[dim] ?? 0) + 1;
    }
  const ratings = Object.fromEntries(
    Object.entries(sums).map(([dim, sum]) => [dim, Math.round((sum / ratedCounts[dim]!) * 10) / 10]),
  );

  // Tags, grouped by facet in the order of the facet file, commonest first inside each.
  const tagCounts = new Map<string, number>();
  for (const { track } of listed) for (const id of track.tags) tagCounts.set(id, (tagCounts.get(id) ?? 0) + 1);
  const tagById = new Map(dict.tags.map((t) => [t.id, t]));
  const facets: ProfileFacet[] = dict.facets
    .map((f) => ({
      id: f.id,
      name: f.name,
      tags: [...tagCounts]
        .flatMap(([id, count]) => {
          const t = tagById.get(id);
          return t && t.facet === f.id ? [{ id, name: t.name, definition: t.definition, count }] : [];
        })
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, locale)),
    }))
    .filter((f) => f.tags.length);

  // Co-featured: everyone else credited on the listed tracks. Names that belong to another
  // hub link to it; the hub's own names are never counted as a guest.
  const own = new Set(artistNames(artist).map(normalizeName));
  const hubByName = new Map<string, PublicArtist>();
  for (const h of hubs) if (h.id !== artist.id) for (const n of artistNames(h)) hubByName.set(normalizeName(n), h);
  const guests = new Map<string, ProfileCoArtist>();
  for (const { track } of listed) {
    // A track that credits one person twice counts once.
    const seen = new Set<string>();
    for (const name of track.artists) {
      const key = normalizeName(name);
      if (!key || own.has(key)) continue;
      const hub = hubByName.get(key);
      // Different spellings of one hub's names are one guest.
      const groupKey = hub ? `hub:${hub.id}` : key;
      if (seen.has(groupKey)) continue;
      seen.add(groupKey);
      const g = guests.get(groupKey);
      if (g) g.count++;
      else guests.set(groupKey, { name: hub?.name ?? name, count: 1, ...(hub ? { hub: { id: hub.id, name: hub.name } } : {}) });
    }
  }
  const coFeatured = [...guests.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, locale));

  const roleCounts = new Map<string, number>();
  for (const { role } of listed) if (role) roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1);
  const roles = [...roleCounts]
    .map(([role, count]) => ({ role, count }))
    .sort((a, b) => b.count - a.count || a.role.localeCompare(b.role, locale));

  return {
    tracks: listed,
    taggedCount: listed.filter((l) => l.track.tags.length > 0).length,
    ratings,
    ratedCounts,
    facets,
    coFeatured,
    roles,
  };
}
