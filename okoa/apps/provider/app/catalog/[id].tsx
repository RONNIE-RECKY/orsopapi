import {
  AmountField,
  Button,
  Card,
  Chip,
  colors,
  errorMessage,
  Icon,
  Notice,
  radius,
  Row,
  Screen,
  Segmented,
  space,
  Text,
  TextField,
} from '@okoa/mobile';
import {
  categoriesOf,
  CATEGORY_CONFIG,
  formatDuration,
  PART_CONDITION_LABEL,
  PART_CONDITIONS,
  type CatalogCategory,
  type CatalogItemDTO,
  type CatalogKind,
  type PartCondition,
  type ProviderType,
} from '@okoa/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Switch, View } from 'react-native';
import { useCatalog, useDeleteCatalogItem, useProviderProfile, useSaveCatalogItem, type PickedFile } from '@/api';
import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { pickFile, type PickSource } from '@/pickers';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const DURATIONS = [30, 60, 120, 240, 24 * 60];

export default function CatalogItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: provider } = useProviderProfile();
  const catalog = useCatalog();
  const isNew = id === 'new';
  const item = isNew ? null : catalog.data?.find((i) => i.id === id);

  if (!provider || (!isNew && !item)) return null;
  return <ItemForm key={item?.id ?? 'new'} item={item ?? null} providerType={provider.type} />;
}

const toText = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
const toCount = (s: string) => {
  const digits = s.replace(/[^\d]/g, '');
  return digits ? Number(digits) : null;
};

function defaultKind(type: ProviderType): CatalogKind {
  return type === 'spare_parts' || type === 'fuel_station' ? 'part' : 'service';
}

function ItemForm({ item, providerType }: { item: CatalogItemDTO | null; providerType: ProviderType }) {
  const save = useSaveCatalogItem(item?.id);
  const remove = useDeleteCatalogItem();

  const [kind, setKind] = useState<CatalogKind>(item?.kind ?? defaultKind(providerType));
  const [category, setCategory] = useState<CatalogCategory | null>(item?.category ?? null);
  const [name, setName] = useState(item?.name ?? '');
  const [brand, setBrand] = useState(item?.brand ?? '');
  const [condition, setCondition] = useState<PartCondition>(item?.condition ?? 'new');
  const [price, setPrice] = useState<number | undefined>(item?.price);
  const [fits, setFits] = useState(item ? item.fittingPrice !== null : false);
  const [fittingPrice, setFittingPrice] = useState<number | undefined>(item?.fittingPrice ?? undefined);
  const [stock, setStock] = useState(toText(item?.stock));
  const [vehicleFit, setVehicleFit] = useState(item?.vehicleFit ?? '');
  const [duration, setDuration] = useState<number | null>(item?.durationMinutes ?? null);
  const [description, setDescription] = useState(item?.description ?? '');
  const [isActive, setIsActive] = useState(item?.isActive ?? true);
  // undefined keeps the saved photo, null removes it.
  const [photo, setPhoto] = useState<PickedFile | null | undefined>(undefined);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPart = kind === 'part';
  const preview = photo ? photo.uri : photo === null ? null : (item?.photoUrl ?? null);
  const durations = duration && !DURATIONS.includes(duration) ? [...DURATIONS, duration] : DURATIONS;
  const valid = Boolean(
    category && name.trim().length >= 2 && price && price >= 100 && (!isPart || !fits || fittingPrice !== undefined),
  );

  function changeKind(next: CatalogKind) {
    setKind(next);
    if (category && CATEGORY_CONFIG[category].kind !== next) setCategory(null);
  }

  async function choosePhoto(source: PickSource) {
    setError(null);
    try {
      const file = await pickFile(source, 'item');
      if (!file) return;
      if (file.mimeType !== 'image/jpeg' && file.mimeType !== 'image/png') {
        setError('Use a JPG or PNG photo.');
        return;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        setError('That photo is larger than 5 MB. Try another one.');
        return;
      }
      setPhoto(file);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function submit() {
    if (!category || !price) return;
    setError(null);
    try {
      await save.mutateAsync({
        kind,
        category,
        name: name.trim(),
        brand: isPart ? brand.trim() || null : null,
        condition: isPart ? condition : null,
        price,
        fittingPrice: isPart && fits && fittingPrice !== undefined ? fittingPrice : null,
        stock: isPart ? toCount(stock) : null,
        vehicleFit: isPart ? vehicleFit.trim() || null : null,
        durationMinutes: isPart ? null : duration,
        description: description.trim() || null,
        isActive,
        ...(photo !== undefined ? { photo } : {}),
      });
      router.back();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function destroy() {
    if (!item) return;
    try {
      await remove.mutateAsync(item.id);
      router.back();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const photoOptions: SheetOption[] = [
    { label: 'Take a photo', icon: 'camera-outline', onPress: () => void choosePhoto('camera') },
    { label: 'Choose from library', icon: 'images-outline', onPress: () => void choosePhoto('library') },
  ];
  if (preview)
    photoOptions.push({
      label: 'Remove photo',
      icon: 'trash-outline',
      destructive: true,
      onPress: () => setPhoto(null),
    });

  return (
    <Screen
      footer={
        <Button
          title={item ? 'Save changes' : 'Add to shop'}
          onPress={submit}
          loading={save.isPending}
          disabled={!valid}
        />
      }
      contentStyle={{ gap: space.xl }}
    >
      <Stack.Screen options={{ title: item ? 'Edit item' : 'New item' }} />

      <Segmented<CatalogKind>
        value={kind}
        onChange={changeKind}
        options={[
          { value: 'part', label: 'Spare part' },
          { value: 'service', label: 'Service' },
        ]}
      />

      <Pressable
        onPress={() => setPhotoSheet(true)}
        accessibilityRole="button"
        accessibilityLabel={preview ? 'Change photo' : 'Add a photo'}
        style={styles.photo}
      >
        {preview ? (
          <Image source={{ uri: preview }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
        ) : (
          <View style={{ alignItems: 'center', gap: space.xs }}>
            <Icon name="camera-outline" size={28} color={colors.muted} />
            <Text variant="label" color={colors.muted}>
              Add a photo
            </Text>
          </View>
        )}
      </Pressable>

      <View style={{ gap: space.sm }}>
        <Text variant="label" color={colors.inkSoft}>
          Category
        </Text>
        <View style={styles.wrap}>
          {categoriesOf(kind).map((c) => (
            <Chip key={c} label={CATEGORY_CONFIG[c].label} selected={category === c} onPress={() => setCategory(c)} />
          ))}
        </View>
      </View>

      <TextField
        label="Name"
        value={name}
        onChangeText={setName}
        placeholder={isPart ? 'e.g. Front brake pads' : 'e.g. Full service with oil change'}
        maxLength={80}
      />

      <AmountField
        label={isPart ? 'Price (each)' : 'Price'}
        value={price}
        onChange={setPrice}
        hint={isPart ? 'What the customer pays you for one.' : 'Your standard price for this service.'}
      />

      {isPart ? (
        <Card style={{ gap: space.md }}>
          <Row justify="space-between" gap={space.lg}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="bodyStrong">We fit this part</Text>
              <Text variant="caption" color={colors.muted}>
                Drivers can ask you to fit it when they order, at the price you set here.
              </Text>
            </View>
            <Switch
              value={fits}
              onValueChange={setFits}
              trackColor={{ true: colors.brand, false: colors.lineStrong }}
              thumbColor="#fff"
              accessibilityLabel="We fit this part"
            />
          </Row>
          {fits ? (
            <AmountField
              label="Your fitting price (each)"
              value={fittingPrice}
              onChange={setFittingPrice}
              hint="Labour for fitting one. Enter 0 if fitting is free with the part."
            />
          ) : null}
        </Card>
      ) : null}

      {isPart ? (
        <Card style={{ gap: space.lg }}>
          <TextField
            label="Brand (optional)"
            value={brand}
            onChangeText={setBrand}
            placeholder="e.g. Bosch"
            maxLength={40}
          />
          <View style={{ gap: space.sm }}>
            <Text variant="label" color={colors.inkSoft}>
              Condition
            </Text>
            <Row gap={space.sm}>
              {PART_CONDITIONS.map((c) => (
                <Chip
                  key={c}
                  label={PART_CONDITION_LABEL[c]}
                  selected={condition === c}
                  onPress={() => setCondition(c)}
                />
              ))}
            </Row>
          </View>
          <TextField
            label="Fits (optional)"
            value={vehicleFit}
            onChangeText={setVehicleFit}
            placeholder="e.g. Toyota Premio, Allion 2007–2016"
            maxLength={120}
          />
          <TextField
            label="In stock (optional)"
            value={stock}
            onChangeText={setStock}
            keyboardType="number-pad"
            placeholder="Leave empty if you don’t count stock"
            hint="When it reaches zero the item shows as out of stock. Completed orders count it down."
            maxLength={6}
          />
        </Card>
      ) : (
        <View style={{ gap: space.sm }}>
          <Text variant="label" color={colors.inkSoft}>
            About how long it takes
          </Text>
          <View style={styles.wrap}>
            {durations.map((m) => (
              <Chip key={m} label={formatDuration(m)} selected={duration === m} onPress={() => setDuration(m)} />
            ))}
            <Chip label="Varies" selected={duration === null} onPress={() => setDuration(null)} />
          </View>
        </View>
      )}

      <TextField
        label="Description (optional)"
        value={description}
        onChangeText={setDescription}
        placeholder={
          isPart
            ? 'Part number, warranty, anything a buyer should know.'
            : 'What is included and what the driver should bring.'
        }
        multiline
        maxLength={500}
      />

      <Card>
        <Row justify="space-between" gap={space.lg}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong">Show in the shop</Text>
            <Text variant="caption" color={colors.muted}>
              Turn off to hide it from drivers without deleting it.
            </Text>
          </View>
          <Switch
            value={isActive}
            onValueChange={setIsActive}
            trackColor={{ true: colors.brand, false: colors.lineStrong }}
            thumbColor="#fff"
          />
        </Row>
      </Card>

      {error ? <Notice tone="danger" title={error} /> : null}

      {item ? (
        <Button
          title="Delete item"
          variant="danger"
          size="md"
          icon="trash-outline"
          onPress={() => setConfirmDelete(true)}
        />
      ) : null}

      <ActionSheet
        visible={photoSheet}
        title="Item photo"
        options={photoOptions}
        onClose={() => setPhotoSheet(false)}
      />
      <ActionSheet
        visible={confirmDelete}
        title="Delete this item?"
        message="It disappears from the shop. Orders already placed are not affected."
        options={[{ label: 'Delete item', icon: 'trash-outline', destructive: true, onPress: () => void destroy() }]}
        onClose={() => setConfirmDelete(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: {
    height: 160,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
