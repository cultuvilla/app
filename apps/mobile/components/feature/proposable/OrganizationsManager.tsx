import { useState } from 'react';
import { ScrollView } from 'react-native';
import {
  requestOrganization, newOrganizationId, approveOrganization, watchOrganizationsByMunicipality,
} from '@cultuvilla/shared/services/organizationService';
import { uploadOrganizationImage } from '@cultuvilla/shared/services/imageService';
import {
  PROPOSABLE_ORGANIZATION_TYPES,
  hasAyuntamiento,
  type OrganizationData,
  type OrganizationType,
} from '@cultuvilla/shared/models/organization/OrganizationDataModel';
import { VStack, FieldLabel } from '../../primitives';
import { Toggle } from '../../primitives/Toggle';
import { pickImageAsBlob } from '../../../lib/images';
import { useT } from '../../../lib/i18n';
import { useWatch } from '../../../lib/hooks/useWatch';
import { useEntityCapabilities } from '../../../lib/auth/useEntityCapabilities';
import { ProposableForm } from './ProposableForm';
import { classifyCallableError, observability, OBSERVABILITY_EVENTS } from '@cultuvilla/shared';
import { useCallableErrorHandler } from '../../../lib/callableError';

/**
 * "Añadir agrupación" form. A villager proposes a peña/asociación/otros
 * (pending); an organizer proposes-then-auto-approves. Calls `onCreated` after
 * submit. The ayuntamiento is offered only while the pueblo has none, and its
 * request always waits for approval, whoever sends it. Editing/deleting an org
 * lives on the org's own edit screen, not here.
 */
export function OrganizationsManager({
  villageId,
  initialType = 'peña',
  onCreated,
}: {
  villageId: string;
  /** Preselects the type picker when opened from the add-content sheet. */
  initialType?: OrganizationType;
  onCreated?: () => void;
}) {
  const { t } = useT();
  const showCallableError = useCallableErrorHandler();
  const { canManage, uid } = useEntityCapabilities(villageId);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<OrganizationType>(initialType);
  // Mint the id first so images can be uploaded to the org's storage path
  // before the doc write — proposers can't update the doc afterwards (org
  // update is admin-only).
  const [orgId] = useState(newOrganizationId);
  const [images, setImages] = useState<string[]>([]);
  const [addingImage, setAddingImage] = useState(false);
  const [membersPublic, setMembersPublic] = useState(true);
  const [saving, setSaving] = useState(false);

  // Until the pueblo's groups are in (or if they fail to load), it isn't offered.
  const orgs = useWatch<(OrganizationData & { id: string })[]>(
    'proposeOrganization:watchOrganizations',
    villageId,
    (next, error) => watchOrganizationsByMunicipality(villageId, undefined, next, error),
  );
  const canRequestAyuntamiento = !!orgs.data && !hasAyuntamiento(orgs.data, villageId);
  const types: readonly OrganizationType[] = canRequestAyuntamiento
    ? [...PROPOSABLE_ORGANIZATION_TYPES, 'ayuntamiento']
    : PROPOSABLE_ORGANIZATION_TYPES;
  // Someone else asked for the ayuntamiento while this form had it chosen: ask
  // for another type rather than quietly creating a different kind of group.
  const typeOffered = types.includes(type);
  const approvesOnSubmit = canManage && type !== 'ayuntamiento';

  async function addImage() {
    const picked = await pickImageAsBlob();
    if (!picked) return;
    setAddingImage(true);
    try {
      const url = await uploadOrganizationImage(orgId, picked);
      setImages((prev) => [...prev, url]);
    } catch (e) {
      showCallableError(e, { operation: 'org:uploadImage' });
    } finally {
      setAddingImage(false);
    }
  }

  function removeImage(index: number) {
    setImages((prev) => prev.filter((_, i) => i !== index));
  }

  async function submit() {
    if (!villageId || !name.trim() || !uid) return;
    setSaving(true);
    let succeeded = false;
    try {
      await requestOrganization({
        id: orgId,
        name: name.trim(),
        description: description.trim() || null,
        images,
        type,
        municipalityId: villageId,
        requestedBy: uid,
        status: 'pending',
        membersPublic,
      });
      // Organizer commit: the create path is always pending; auto-approve so the
      // round-trip is invisible (single rules surface + full audit trail).
      if (approvesOnSubmit) await approveOrganization(orgId);
      succeeded = true;
      observability.trackEvent(OBSERVABILITY_EVENTS.ORG_CREATE_SUCCESS, { municipalityId: villageId });
      setName('');
      setDescription('');
      setType('peña');
      setImages([]);
      setMembersPublic(true);
      onCreated?.();
    } catch (e) {
      if (!succeeded) observability.trackEvent(OBSERVABILITY_EVENTS.ORG_CREATE_ERROR, { municipalityId: villageId });
      const taken = type === 'ayuntamiento' && classifyCallableError(e).matchedCode.endsWith('already-exists');
      showCallableError(e, {
        operation: 'org:create',
        ...(taken ? { detail: t('organization.ayuntamientoTaken') } : {}),
      });
    } finally {
      setSaving(false);
    }
  }

  const typeLabel = (ty: OrganizationType) => t(`organization.${ty}`);

  // A ScrollView that takes taps: on iOS the multiline description's keyboard
  // otherwise covers the submit with no way to close it (return adds a line).
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="p-4">
      <ProposableForm
        images={images}
        onAddImage={addImage}
        onRemoveImage={removeImage}
        addingImage={addingImage}
        imageLabels={{
          add: t('organization.addImage'),
          remove: t('organization.removeImage'),
        }}
        name={name}
        onChangeName={setName}
        nameLabel={t('organization.name')}
        nameTestID="org-name-input"
        imagesTestID="org-images"
        descriptionTestID="org-description"
        typeTestIDPrefix="org-type"
        description={description}
        onChangeDescription={setDescription}
        descriptionLabel={t('organization.description')}
        typeLabel={t('organization.type')}
        typeOptions={types.map((ty) => ({ value: ty, label: typeLabel(ty) }))}
        typeValue={type}
        onChangeType={(v) => setType(v as OrganizationType)}
        footer={
          <VStack gap={1}>
            <FieldLabel>{t('organization.privacy')}</FieldLabel>
            <Toggle
              value={membersPublic}
              onValueChange={setMembersPublic}
              label={
                membersPublic
                  ? t('organization.membersPublicLabel')
                  : t('organization.membersPrivateHint')
              }
              testID="org-members-public-toggle"
            />
          </VStack>
        }
        submitLabel={approvesOnSubmit ? t('village.admin.organizations.add') : t('organization.submitRequest')}
        submitTestID="org-submit"
        onSubmit={submit}
        saving={saving}
        disabled={!name.trim() || !typeOffered}
      />
    </ScrollView>
  );
}
