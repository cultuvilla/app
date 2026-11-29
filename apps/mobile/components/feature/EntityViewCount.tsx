import { Text } from '../primitives/Text';
import { useT } from '../../lib/i18n';

/**
 * How many times an entity was opened — app opens plus shared-link visits on the
 * read site, both feeding the function-owned `readCount`. Views, not people: the
 * copy says "visitas". Shown only to whoever can edit the entity (the caller
 * decides), so it tells an author their post was seen without ranking content
 * for the pueblo (docs/decisions/web-is-a-read-site.md § The view beacon).
 */
export function EntityViewCount({ count }: { count: number }) {
  const { t } = useT();
  return (
    <Text variant="caption" tone="muted" testID="entity-view-count">
      {t('entity.views', { count })}
    </Text>
  );
}
