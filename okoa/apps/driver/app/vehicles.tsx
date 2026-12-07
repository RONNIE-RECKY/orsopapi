import {
  Button,
  Card,
  Chip,
  colors,
  Divider,
  errorMessage,
  Icon,
  ListRow,
  Notice,
  Screen,
  SectionTitle,
  space,
  TextField,
} from '@okoa/mobile';
import { VEHICLE_CLASS_LABEL, VEHICLE_CLASSES, type VehicleClass } from '@okoa/shared';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useAddVehicle, useRemoveVehicle, useVehicles } from '@/api';

export default function Vehicles() {
  const vehicles = useVehicles();
  const add = useAddVehicle();
  const remove = useRemoveVehicle();

  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [plate, setPlate] = useState('');
  const [color, setColor] = useState('');
  const [vehicleClass, setVehicleClass] = useState<VehicleClass>('car');
  const [error, setError] = useState<string | null>(null);

  const valid = make.trim() && model.trim() && plate.trim().length >= 2;

  async function save() {
    setError(null);
    try {
      await add.mutateAsync({ make, model, plate, color: color || null, vehicleClass });
      setMake('');
      setModel('');
      setPlate('');
      setColor('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Screen>
      {vehicles.data?.length ? (
        <View>
          <SectionTitle>Saved</SectionTitle>
          <Card padded={false}>
            {vehicles.data.map((v, i) => (
              <View key={v.id}>
                {i > 0 ? <Divider inset={64} /> : null}
                <ListRow
                  icon="car"
                  iconColor={v.isDefault ? colors.brand : colors.inkSoft}
                  title={`${v.make} ${v.model}`}
                  subtitle={[v.plate, v.color, v.isDefault ? 'Default' : null].filter(Boolean).join(' · ')}
                  right={
                    <Pressable
                      hitSlop={8}
                      accessibilityLabel={`Remove ${v.make} ${v.model}`}
                      onPress={() =>
                        Alert.alert('Remove this vehicle?', `${v.make} ${v.model} · ${v.plate}`, [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(v.id) },
                        ])
                      }
                    >
                      <Icon name="trash-outline" size={20} color={colors.danger} />
                    </Pressable>
                  }
                />
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      <View style={{ gap: space.md }}>
        <SectionTitle>Add a vehicle</SectionTitle>
        <TextField label="Make" value={make} onChangeText={setMake} placeholder="Toyota" autoCapitalize="words" />
        <TextField label="Model" value={model} onChangeText={setModel} placeholder="Premio" autoCapitalize="words" />
        <TextField
          label="Number plate"
          value={plate}
          onChangeText={setPlate}
          placeholder="UBA 123X"
          autoCapitalize="characters"
        />
        <TextField label="Colour" value={color} onChangeText={setColor} placeholder="Silver" autoCapitalize="words" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {VEHICLE_CLASSES.map((c) => (
            <Chip
              key={c}
              label={VEHICLE_CLASS_LABEL[c]}
              selected={vehicleClass === c}
              onPress={() => setVehicleClass(c)}
            />
          ))}
        </View>
        {error ? <Notice tone="danger" title={error} /> : null}
        <Button title="Save vehicle" onPress={save} loading={add.isPending} disabled={!valid} />
      </View>
    </Screen>
  );
}
