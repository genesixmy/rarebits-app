export const MAX_TOURNAMENT_IGN_LENGTH = 8;

export const sanitizeParticipantIgn = (value) => (
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
);

export const normalizeParticipantIgn = (value) => (
  sanitizeParticipantIgn(value).toLowerCase()
);

export const findDuplicateTournamentParticipant = ({
  participants = [],
  ign,
  profileId = null,
  excludeParticipantId = null,
}) => {
  const normalizedIgn = normalizeParticipantIgn(ign);
  const normalizedProfileId = String(profileId || '').trim() || null;
  const normalizedExcludedId = String(excludeParticipantId || '').trim() || null;

  return (Array.isArray(participants) ? participants : []).find((participant) => {
    const participantId = String(participant?.id || '').trim() || null;
    if (normalizedExcludedId && participantId === normalizedExcludedId) {
      return false;
    }

    const participantProfileId = String(participant?.profile_id || '').trim() || null;
    if (normalizedProfileId && participantProfileId && participantProfileId === normalizedProfileId) {
      return true;
    }

    if (!normalizedIgn) return false;
    return normalizeParticipantIgn(participant?.display_name) === normalizedIgn;
  }) || null;
};
