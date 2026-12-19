import { useState } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, ActivityIndicator } from 'react-native';
import { playClickSound } from '../constants/sounds';
import { useLanguage } from '../constants/translations';
import { cancelPendingRequests } from '../constants/socket';
import useDelayedFlag from '../constants/useDelayedFlag';
import RoomCreateScreen from './RoomCreateScreen';
import RoomJoinScreen from './RoomJoinScreen';

export default function GameSettingsScreenOnline({
    onNextCreate,
    onNextJoin,
    onBack,
    playerName,
    setPlayerName,
    duration,
    setDuration,
    roundColors,
    roundNames,
    randomRounds,
    setRandomRounds,
    roundLogos,
    selectedRounds,
    setSelectedRounds,
    roundLength,
    setRoundLength,
    roomCode,
    setRoomCode,
    joinMessage,       // Meldung, mit der der RoomJoinScreen direkt geöffnet wird (z. B. Raum geschlossen)
    clearJoinMessage,
}) {
    const { t } = useLanguage();
    const [showRoomCreate, setShowRoomCreate] = useState(false);
    // Wurde man aus einem Raum geworfen, direkt wieder den Beitreten-Dialog zeigen
    const [showRoomJoin, setShowRoomJoin] = useState(!!joinMessage);
    // Raum wird gerade erstellt (wartet ggf. auf den aufwachenden Server)
    const [creating, setCreating] = useState(false);
    const serverStarting = useDelayedFlag(creating);

    return (
        <View style={styles.screenContainer}>
            <View style={styles.card}>
                <Text style={styles.sectionTitle}>{t('settings.title')}</Text>

                <View>
                    <TouchableOpacity
                        style={[styles.btn, styles.btnPrimary, { marginTop: 15}, creating && styles.btnDisabled]}
                        activeOpacity={0.8}
                        disabled={creating}
                        onPress={() => {
                          setShowRoomCreate(true);
                          playClickSound();
                        }}
                    >
                        {creating
                            ? <ActivityIndicator color="#ffffff" />
                            : <Text style={styles.btnPrimaryText}>{t('settings.createRoom')}</Text>}
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.btn, styles.btnPrimary, { marginTop: 20}, creating && styles.btnDisabled]}
                        activeOpacity={0.8}
                        disabled={creating}
                        onPress={() => {
                          setShowRoomJoin(true);
                          playClickSound();
                        }}
                    >
                        <Text style={styles.btnPrimaryText}>{t('settings.joinRoom')}</Text>
                    </TouchableOpacity>
                    {serverStarting && (
                        <Text style={styles.infoText}>{t('room.serverStarting')}</Text>
                    )}
                </View>

                <TouchableOpacity
                    style={[styles.btn, styles.btnSecondary, { marginTop: 5}]}
                    activeOpacity={0.8}
                    onPress={() => {
                          onBack();
                          playClickSound();
                        }}
                >
                    <Text style={styles.btnSecondaryText}>{t('common.mainMenu')}</Text>
                </TouchableOpacity>
            </View>
            {showRoomCreate && (
                <RoomCreateScreen
                    isCreated={false}
                    onCreate={async () => {
                        setShowRoomCreate(false);
                        setCreating(true);
                        await onNextCreate();
                        // Bei Erfolg wechselt App.js den Screen; sonst (Fehler/abgebrochen) Buttons wieder freigeben
                        setCreating(false);
                    }}
                    onClose={() => setShowRoomCreate(false)}
                    playerName={playerName}
                    setPlayerName={setPlayerName}
                    duration={duration}
                    setDuration={setDuration}
                    roundColors={roundColors}
                    roundNames={roundNames}
                    randomRounds={randomRounds}
                    setRandomRounds={setRandomRounds}
                    roundLogos={roundLogos}
                    selectedRounds={selectedRounds}
                    setSelectedRounds={setSelectedRounds}
                    roundLength={roundLength}
                    setRoundLength={setRoundLength}
                />
            )}
            {showRoomJoin && (
              <RoomJoinScreen
                onJoin={onNextJoin}
                onClose={() => {
                  cancelPendingRequests();   // ein noch wartendes Beitreten nicht mehr abschicken
                  setShowRoomJoin(false);
                  clearJoinMessage?.();
                }}
                initialError={joinMessage ? t(joinMessage) : ''}
                playerName={playerName}
                setPlayerName={setPlayerName}
                roomCode={roomCode}
                setRoomCode={setRoomCode}
              />
            )}
        </View>
    );
}
const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 20,
    padding: 28,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 15,
    elevation: 8,
    gap: 16,
  },
  btn: {
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenContainer: {
    width: '100%',
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sectionTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#1c1c1e',
    textAlign: 'center',
    marginBottom: 16,
    letterSpacing: 2,
  },
  btnPrimary: {
    backgroundColor: '#3799d1',
  },
  btnPrimaryText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: 'bold',
    letterSpacing: 2,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  infoText: {
    color: '#636366',
    fontWeight: '600',
    textAlign: 'center',
    fontSize: 14,
    marginTop: 12,
  },
  btnSecondary: {
    backgroundColor: '#f2f2f7',
    borderWidth: 1,
    borderColor: '#e5e5ea',
  },
  btnSecondaryText: {
    color: '#1c1c1e',
    fontSize: 15,
    fontWeight: 'bold',
    letterSpacing: 2,
  },
});
