import AsyncStorage from '@react-native-async-storage/async-storage';

type Translate = (key: string, params?: Record<string, string>) => string;

/** At most this many names in the question; the rest become "y N más". */
const MAX_NAMES = 3;

/** "Ana", "Ana y Pablo", "Ana, Pablo y Lucía", "Ana, Pablo y 2 más". */
export function joinFamilyNames(names: readonly string[], t: Translate): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length > MAX_NAMES) {
    const shown = names.slice(0, MAX_NAMES - 1).join(', ');
    return t('village.familyVillage.namesMore', { list: shown, count: String(names.length - (MAX_NAMES - 1)) });
  }
  return t('village.familyVillage.namesAnd', {
    list: names.slice(0, -1).join(', '),
    last: names[names.length - 1] ?? '',
  });
}

function dismissKey(uid: string, municipalityId: string): string {
  return `cultuvilla.familyVillageDismissed.${uid}.${municipalityId}`;
}

/** "Ahora no" on one village's ask, remembered on this device. */
export async function dismissFamilyVillageAsk(uid: string, municipalityId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(dismissKey(uid, municipalityId), '1');
  } catch {
    // A lost dismissal only means the ask comes back next visit.
  }
}

/** An unreadable store counts as not dismissed: the ask is harmless to repeat. */
export async function isFamilyVillageAskDismissed(uid: string, municipalityId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(dismissKey(uid, municipalityId))) !== null;
  } catch {
    return false;
  }
}
