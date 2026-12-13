import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import tinycolor from 'tinycolor2';
import {COLOR_IMAGES } from '../constants/colors';
import { POINTS_PER_VOTE, POINTS_PER_BURN } from '../constants/stats';
import { Ionicons } from '@expo/vector-icons';
import LottieView from 'lottie-react-native';
import Svg, { Circle } from 'react-native-svg';
import thumbsUp from '../../assets/Thumbs up.json';
import { playStampSound, playTypingSound, playVoteSound,stopSound, playPopSound, playCountingSound } from '../constants/sounds';
import { playMusic, stopMusic, playFadeOut } from '../constants/music';
import { getDateLocale, useLanguage } from '../constants/translations';
import {
StyleSheet,
Text,
View,
TouchableOpacity,
Animated,
Easing, 
Image,
SafeAreaView,
Dimensions,
PanResponder,
Pressable,
Alert,
} from 'react-native';

// Voting-Timer (gleiche Maße wie der Timer im AnswerScreen)
const VOTE_TIMER_SIZE = 52;
const VOTE_TIMER_STROKE = 4;
const VOTE_TIMER_RADIUS = (VOTE_TIMER_SIZE - VOTE_TIMER_STROKE) / 2;
const VOTE_TIMER_CIRCUMFERENCE = 2 * Math.PI * VOTE_TIMER_RADIUS;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
import { socket, request } from '../constants/socket';

const splitWords = str => str.split(/\s+/).filter(Boolean);

function fitsInBox(lines, text, box) {
    // 1. Höhe
    const height = lines.reduce((sum, l) => sum + l.height, 0);
    if (height > box.height) return false;

    // 2. Breite
    const widest = lines.reduce((m, l) => Math.max(m, l.width), 0);
    if (widest > box.width + 0.5) return false;

    // 3. Kein Wort darf mitten drin umgebrochen sein
    const original = splitWords(text);
    const rendered = lines.flatMap(l => splitWords(l.text));
    return (
        original.length === rendered.length &&
        original.every((w, i) => w === rendered[i])
    );
}

function FittedText({ text, style, box, minFontSize, maxFontSize, verticalAlign, visibleChars }) {
    const width = box.width - 4; // Sicherheitsrand gegen abgeschnittene Buchstaben
    const area = { width, height: box.height };

    const sizes = useMemo(() => {
        const step = Math.max(1, Math.ceil((maxFontSize - minFontSize) / 30));
        const list = [];
        for (let s = minFontSize; s < maxFontSize; s += step) list.push(s);
        list.push(maxFontSize);
        return list;
    }, [minFontSize, maxFontSize]);

    const [fits, setFits] = useState({});

    const report = (size, lines) =>
        setFits(prev =>
            prev[size] !== undefined
                ? prev
                : { ...prev, [size]: fitsInBox(lines, text, area) }
        );

    const allReported = Object.keys(fits).length === sizes.length;
    const best = allReported
        ? Math.max(minFontSize, ...sizes.filter(s => fits[s]))
        : minFontSize;

    const chars = Array.from(text);
    const shown = chars.slice(0, visibleChars).join('');
    const rest = chars.slice(visibleChars).join('');

    return (
        <>
            {!allReported &&
                sizes.map(s => (
                    <Text
                        key={s}
                        pointerEvents="none"
                        style={[
                            style,
                            { fontSize: s, position: 'absolute', top: 0, left: 0, width, opacity: 0 },
                        ]}
                        onTextLayout={e => report(s, e.nativeEvent.lines)}
                    >
                        {text}
                    </Text>
                ))}

            {allReported && (
                <View
                    pointerEvents="none"
                    style={[
                        StyleSheet.absoluteFill,
                        { justifyContent: verticalAlign, alignItems: 'center' },
                    ]}
                >
                    <Text style={[style, { fontSize: best, width }]}>
                        {shown}
                        {rest ? <Text style={{ color: 'transparent' }}>{rest}</Text> : null}
                    </Text>
                </View>
            )}
        </>
    );
}

function AutoSizeText({
    text,
    style,
    minFontSize = 10,
    maxFontSize = 54,
    verticalAlign = 'flex-start',
    stamp, 
    visibleChars = Infinity,
    overflowVisible = false,
}) {
    const [box, setBox] = useState(null);

    const onLayout = useCallback(e => {
        const { width, height } = e.nativeEvent.layout;
        setBox(prev =>
            prev && prev.width === width && prev.height === height
                ? prev
                : { width, height }
        );
    }, []);

    const stampStyle = useMemo(() => {
        if (!stamp) return null;
        return {
            opacity: stamp.interpolate({
                inputRange: [0, 0.2, 1],
                outputRange: [0, 1, 1],
                extrapolate: 'clamp',
            }),
            transform: [
                { scale: stamp.interpolate({ inputRange: [0, 1], outputRange: [2.2, 1] }) },
                { rotate: stamp.interpolate({ inputRange: [0, 1], outputRange: ['-8deg', '0deg'] }) },
            ],
        };
    }, [stamp]);

    return (
        <Animated.View
            style={[
                {
                    flex: 1, alignSelf: 'stretch', minWidth: 0, minHeight: 0,
                    overflow: overflowVisible ? 'visible' : 'hidden',   // <- geändert
                },
                stampStyle,
            ]}
            onLayout={onLayout}
        >
            {box && box.width > 0 && box.height > 0 && (
                <FittedText
                    key={`${text}|${box.width}|${box.height}|${minFontSize}|${maxFontSize}`}
                    text={text}
                    style={style}
                    box={box}
                    minFontSize={minFontSize}
                    maxFontSize={maxFontSize}
                    verticalAlign={verticalAlign}
                    visibleChars={visibleChars}
                />
            )}
        </Animated.View>
    );
}

export default function EvaluationScreen({
onShowResult,
players,
playerCount,
currentPlayerIndex,
onNext,
evaluationData,
evaluationOrder,
currentLogo,
primaryColor,
secondaryColor,
tertiaryColor,
gameMode,
onVote,
isOnline,
ownPlayerIndex,
startInVoting,
votingTimer,          // Online: { endsAt, duration } vom Server, sonst null

}) {
const { language, t } = useLanguage();

const [showResult, setShowResult] = useState(true);
const [showResponse, setShowResponse] = useState(false);

const [typedChars, setTypedChars] = useState(0);
const stampAnim = useRef(new Animated.Value(0)).current;
const [stampActive, setStampActive] = useState(false);

const [allRevealed, setAllRevealed] = useState(startInVoting);
const [revealIndex, setRevealIndex] = useState(0);

const [votesLeft, setVotesLeft] = useState(playerCount);
const votingDone = votesLeft <= 0;
const votesCast = playerCount - votesLeft;
const voter = isOnline ? players[ownPlayerIndex] : players[Math.min(votesCast, playerCount - 1)];
const [hasVoted, setHasVoted] = useState(false);
const voteLockRef = useRef(false);

// ---------- Voting-Timer (nur online) ----------
const showVoteTimer = isOnline && allRevealed && votingTimer != null && !hasVoted && !votingDone;
const [voteSecondsLeft, setVoteSecondsLeft] = useState(votingTimer?.duration ?? 0);
const [voteTimeUp, setVoteTimeUp] = useState(false);
const voteTimeUpRef = useRef(false);
voteTimeUpRef.current = voteTimeUp;
const voteRingAnim = useRef(new Animated.Value(0)).current;

useEffect(() => {
    if (!showVoteTimer) return;

    const totalMs = votingTimer.duration * 1000;
    const end = votingTimer.endsAt;
    const leftAtStart = Math.max(0, Math.min(totalMs, end - Date.now()));

    // Ring: eine Animation über die restliche Zeit (wie im AnswerScreen)
    voteRingAnim.setValue(1 - leftAtStart / totalMs);
    const anim = Animated.timing(voteRingAnim, {
        toValue: 1,
        duration: leftAtStart,
        easing: Easing.linear,
        useNativeDriver: false,
    });
    anim.start();

    const tick = () => {
        const leftMs = Math.max(0, Math.min(totalMs, end - Date.now()));
        setVoteSecondsLeft(Math.ceil(leftMs / 1000));
        if (leftMs <= 0) {
            clearInterval(interval);
            setVoteTimeUp(true);   // keine Stimme mehr; der Server beendet die Phase selbst
        }
    };
    const interval = setInterval(tick, 250);
    tick();

    return () => {
        clearInterval(interval);
        anim.stop();
    };
}, [showVoteTimer, votingTimer]);

const voteRingOffset = voteRingAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, VOTE_TIMER_CIRCUMFERENCE],
});

const stampScale = useRef(new Animated.Value(0.3)).current;
const stampOpacity = useRef(new Animated.Value(0)).current;
const thumbsUpLottieRef = useRef(null);
const pressScale = useRef(new Animated.Value(1)).current;
const voteAnim = useRef(null);

const playVoteFeedback = () => {
    // laufende Animation stoppen, falls jemand schnell mehrfach tippt
    voteAnim.current?.stop();
    stampScale.setValue(0.3);
    stampOpacity.setValue(0);
    pressScale.setValue(1);
    thumbsUpLottieRef.current?.reset();
    thumbsUpLottieRef.current?.play();

    voteAnim.current = Animated.parallel([
        // Stempel poppt auf
        Animated.spring(stampScale, {
            toValue: 1,
            friction: 4,
            tension: 120,
            useNativeDriver: true,
        }),
        // Stempel ein- und wieder ausblenden
        Animated.sequence([
            Animated.timing(stampOpacity, { toValue: 1, duration: 120, useNativeDriver: true }),
            Animated.delay(450),
            Animated.timing(stampOpacity, { toValue: 0, duration: 250, useNativeDriver: true }),
        ]),
        // Karte drückt sich kurz ein
        Animated.sequence([
            Animated.timing(pressScale, { toValue: 0.96, duration: 80, useNativeDriver: true }),
            Animated.spring(pressScale, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
        ]),

    ]);
    voteAnim.current.start();
};

const handleVote = async () => {
    if (isSwiping.current || votesLeft <= 0) return;

    if (isOwnCard) {
        playDenyFeedback();
        return;
    }

    if (isOnline){
        if (hasVoted || voteTimeUp || voteLockRef.current) return;
        voteLockRef.current = true; 

        const entry = evaluationOrder[displayIndex];
        const response = await request('submitVote', { voteIndex: entry });
        if (!response.ok) {
            voteLockRef.current = false;   
            if (voteTimeUpRef.current) return;   // Zeit war gerade um: Server hat abgelehnt, kein Fehler anzeigen
            Alert.alert(
                t('room.error'),
                response.unreachable ? t('room.serverUnreachable') : (response.error ?? t('room.unknownError'))
            );
            return;
        }
        setHasVoted(true);
        playVoteFeedback();
        playVoteSound();
        return;
    }

    onVote(evaluationOrder[displayIndex]);
    setCardVotes((prev) =>
        prev.map((v, i) => (i === evaluationOrder[displayIndex] ? v + 1 : v))
    );
    setVotesLeft((v) => v - 1);
    playVoteFeedback();
    playVoteSound();
};


const [cardVotes, setCardVotes] = useState(() => Array(playerCount).fill(0));
const [tallyActive, setTallyActive] = useState(false);
const [tallyIndex, setTallyIndex] = useState(-1);
const tallyOrderIdx = evaluationOrder[tallyIndex];
const tallyVotes = cardVotes[tallyOrderIdx] ?? 0;
const tallyResponseAuthor = players[tallyOrderIdx];
const tallyAnswerAuthor = players[evaluationData[tallyOrderIdx]?.originalIndex];
const popTimers = useRef([]);

//Hochzählanimation bei Punkten von den einzelnen Spielern
const countAnim = useRef(new Animated.Value(0)).current;
const [countProgress, setCountProgress] = useState(0);

// Facebook: verfügbare Breite für das Bild (Höhe = 60 %, Bilder sind 1000x600 px)
const [facebookImageWidth, setFacebookImageWidth] = useState(0);
const countSoundOn = useRef(false);

//Punkte hochzählen und dabei Sound abspielen
useEffect(() => {
    const id = countAnim.addListener(({ value }) => {
        setCountProgress(value);

        if (value > 0 && value < 1 && !countSoundOn.current) {
            countSoundOn.current = true;
            playCountingSound();
        }
        if (value >= 1 && countSoundOn.current) {
            countSoundOn.current = false;
            stopSound();
        }
    });
    return () => {
        countAnim.removeListener(id);
        stopSound();
    };
}, []);

const flameScales = useRef(
    Array.from({ length: playerCount }, () => new Animated.Value(0))
).current;
const pointsAnim = useRef(new Animated.Value(0)).current;
const tallyTimer = useRef(null);

const logoHeight = useRef(new Animated.Value(256)).current;
const logoOpacity = useRef(new Animated.Value(1)).current;

const votingBarTranslateY = useRef(new Animated.Value(-300)).current;
const voteButtonTranslateY = useRef(new Animated.Value(300)).current;

const SCREEN_WIDTH = Dimensions.get('window').width;
const resultTranslateX = useRef(new Animated.Value(0)).current;

const cardOpacity = useRef(new Animated.Value(0)).current;
const cardScale = useRef(new Animated.Value(0.9)).current;

const displayIndex = allRevealed ? revealIndex : currentPlayerIndex;
const isOwnCard = !votingDone && evaluationOrder[displayIndex] === (isOnline ? ownPlayerIndex : votesCast);

const STEP = SCREEN_WIDTH;
const SWIPE_THRESHOLD = 100;

const scrollX = useRef(new Animated.Value(0)).current;
const revealIndexRef = useRef(0);
const isSwiping = useRef(false);
const shakeX = useRef(new Animated.Value(0)).current;

const cardX = useMemo(
    () => evaluationOrder.map((_, i) => Animated.add(scrollX, i * STEP)),
    [evaluationOrder.length, scrollX]
);

const playDenyFeedback = () => {
    shakeX.setValue(0);
    Animated.sequence([
        Animated.timing(shakeX, { toValue: 10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: -10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: 6, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
};

//Voting Ergebnisse inkl. Punkte für die einzelnen Spieler
const playTallyReveal = (votes, onDone) => {
    flameScales.forEach((v) => v.setValue(0));
    pointsAnim.setValue(0);
    countAnim.setValue(0);
    countSoundOn.current = votes === 0;

    // alte Timer aufräumen
    popTimers.current.forEach(clearTimeout);
    popTimers.current = [];

    // Pop-Sound passend zu jeder Flamme
    for (let i = 0; i < votes; i++) {
        popTimers.current.push(setTimeout(() => playPopSound(), i * 180));
    }


    Animated.sequence([
        // Daumen poppen nacheinander auf
        Animated.stagger(
            180,
            flameScales.slice(0, votes).map((v) =>
                Animated.spring(v, { toValue: 1, friction: 4, tension: 140, useNativeDriver: true })
            )
        ),
        // danach fährt die Punkteleiste ein
        Animated.timing(pointsAnim, { toValue: 1, duration: 350, useNativeDriver: true }),
        // Punkte zählen von 0 hoch
        Animated.timing(countAnim, {
            toValue: 1,
            duration: 900,
            delay: 200,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: false,
        }),
    ]).start(({ finished }) => finished && onDone());
};

const runTally = (k) => {
    setTallyIndex(k);
    playTallyReveal(cardVotes[evaluationOrder[k]], () => {
        // Karte kurz stehen lassen, dann weiter
        tallyTimer.current = setTimeout(() => {
            if (k >= evaluationOrder.length - 1) {
                onShowResult();
                return;
            }
            Animated.parallel([
                Animated.timing(pointsAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
                Animated.timing(scrollX, {
                    toValue: -(k + 1) * STEP,
                    duration: 350,
                    useNativeDriver: true,
                }),
            ]).start(({ finished }) => {
                if (finished) runTally(k + 1);
            });
        }, 3000);
    });
};

const startTally = () => {
    setTallyActive(true);

    // zu Karte 0 zurückspulen
    Animated.timing(scrollX, {
        toValue: 0,
        duration: revealIndexRef.current === 0 ? 0 : 500,
        useNativeDriver: true,
    }).start(({ finished }) => {
        if (!finished) return;
        revealIndexRef.current = 0;
        setRevealIndex(0);
        runTally(0);
    });
};

useEffect(() => {
    if (!votingDone) return;
    const t = setTimeout(startTally, 900);
    return () => clearTimeout(t);
}, [votingDone]);

useEffect(() => () => {
    clearTimeout(tallyTimer.current);
    popTimers.current.forEach(clearTimeout);
}, []);


useEffect(() => {
    Animated.parallel([
        Animated.timing(cardOpacity, {
            toValue: 1,
            duration: 400,
            useNativeDriver: true,
        }),
        Animated.spring(cardScale, {
            toValue: 1,
            friction: 7,
            tension: 50,
            useNativeDriver: true,
        }),
    ]).start();
}, []);

useEffect(() => {
    Animated.timing(scrollX, {
        toValue: 0,
        duration: 0,
        useNativeDriver: true,
    }).start();
}, []);
//Anfangsanimation
useEffect(() => {
    if (!showResult) return;
    if (allRevealed) return;

    // Neue Box links außerhalb des Screens starten
    resultTranslateX.setValue(SCREEN_WIDTH);

    // Von links nach innen animieren
    Animated.timing(resultTranslateX, {
        toValue: 0,
        duration: 500,
        useNativeDriver: true,
    }).start();

}, [showResult, currentPlayerIndex, allRevealed]);
//Animation für das Showcase
useEffect(() => {
    if (!showResult) return;
    if (allRevealed) return;

    const REVEAL_DELAY = 3000;   // ab dann wird die response angezeigt
    const HOLD_AFTER = 4000;     // so lange bleibt die Karte danach noch stehen

    const revealTimer = setTimeout(() => setShowResponse(true), REVEAL_DELAY);

    const nextTimer = setTimeout(() => {
        if (currentPlayerIndex >= playerCount - 1) {
            setAllRevealed(true);
            if (isOnline) {
                request('startVotingPhase', { order: evaluationOrder }).then((response) => {
                    if (!response.ok) {
                        Alert.alert(
                            t('room.error'),
                            response.unreachable ? t('room.serverUnreachable') : (response.error ?? t('room.unknownError'))
                        );
                    }
                });
            }
            revealIndexRef.current = currentPlayerIndex;
            scrollX.setValue(-currentPlayerIndex * STEP);
            setRevealIndex(currentPlayerIndex);
            return;
        }

        Animated.timing(resultTranslateX, {
            toValue: -SCREEN_WIDTH,
            duration: 350,
            useNativeDriver: true,
        }).start(({ finished }) => {
            if (finished) {
                resultTranslateX.setValue(-SCREEN_WIDTH);
                setShowResponse(false);
                setTypedChars(0); 
                onNext();
            }
        });
    }, REVEAL_DELAY + HOLD_AFTER);

    return () => {
        clearTimeout(revealTimer);
        clearTimeout(nextTimer);
    };
}, [showResult, allRevealed, currentPlayerIndex, playerCount, onNext]);

//Tippen Animation
useEffect(() => {
    if (!showResult || allRevealed) return;

    const answer = evaluationData[evaluationOrder[currentPlayerIndex]]?.originalAnswer ?? '';
    const total = Array.from(answer).length;

    setTypedChars(0);

    const interval = Math.max(10, Math.min(30, 700 / Math.max(total, 1)));

    let timer;

    const startTimer = setTimeout(() => {

        playTypingSound();

        let n = 0;
        timer = setInterval(() => {
            n += 1;
            setTypedChars(n);
            if (n >= total) {
                clearInterval(timer);
                stopSound();
            }
        }, interval);
    }, 300);

    return () => {
        clearTimeout(startTimer);
        clearInterval(timer);
        stopSound();                     
    };
}, [showResult, allRevealed, currentPlayerIndex]);
//Text Einschlaganimation
useEffect(() => {
    stampAnim.setValue(0);
    if (!showResponse) {
        setStampActive(false);
        return;
    }

    setStampActive(true);

    Animated.timing(stampAnim, {
        toValue: 1,
        duration: 140,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
    }).start(({ finished }) => {
        if (!finished) return;

        //playStamp();
        playStampSound();

        Animated.sequence([
            Animated.timing(pressScale, { toValue: 0.97, duration: 50, useNativeDriver: true }),
            Animated.timing(pressScale, {
                toValue: 1,
                duration: 100,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
            }),
        ]).start(() => setStampActive(false));
    });
}, [showResponse]);

//Logo raus, VotingBar , VotingButton und WeiterButton rein.
useEffect(() => {
    if (!allRevealed) return;

    let cancelled = false;

    (async () => {
        await playFadeOut(1);
        if (!cancelled) playMusic('questionMenu');
    })();

    Animated.parallel([
        Animated.timing(logoOpacity, {
            toValue: 0,
            duration: 600,
            useNativeDriver: false,
        }),
        Animated.timing(logoHeight, {
            toValue: 130,
            duration: 600,
            useNativeDriver: false,
        }),
    ]).start();

    // Voting-Bar von oben
    Animated.sequence([
        Animated.delay(400),
        Animated.spring(votingBarTranslateY, {
            toValue: 0,
            tension: 70,
            friction: 9,
            useNativeDriver: true,
        }),
    ]).start();

    // Abstimmen-Button von unten
    Animated.sequence([
        Animated.delay(600),
        Animated.spring(voteButtonTranslateY, {
            toValue: 0,
            tension: 70,
            friction: 9,
            useNativeDriver: true,
        }),
    ]).start();

    return () => {
        cancelled = true;
    };

}, [allRevealed]);

//Online allVotesSubmitted empfangen
useEffect(() => {
  if (!isOnline) return;
  const handleAllVotes = ({ votes }) => {
    votes.forEach((count, entry) => {
      for (let k = 0; k < count; k++) onVote(entry);   // App.js zählt Votes + Burns wie lokal
    });
    setCardVotes(votes);    // cardVotes ist schon nach Eintrags-Index sortiert → passt direkt
    setVotesLeft(0);        // → votingDone → bestehende Auszählung startet
  };
  socket.on('allVotesSubmitted', handleAllVotes);
  return () => socket.off('allVotesSubmitted', handleAllVotes);
}, [isOnline, onVote]);

const panResponder = useMemo(() => {
    const snapTo = (target) => {
        isSwiping.current = true;
        Animated.timing(scrollX, {
            toValue: -target * STEP,
            duration: 250,
            useNativeDriver: true,
        }).start(() => {
            revealIndexRef.current = target;
            setRevealIndex(target);
            isSwiping.current = false;
        });
    };

    return PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
            !isSwiping.current && Math.abs(g.dx) > Math.abs(g.dy),

        onPanResponderMove: (_, g) => {
            if (isSwiping.current) return;
            const i = revealIndexRef.current;
            let dx = g.dx;
            if ((i === 0 && dx > 0) || (i === playerCount - 1 && dx < 0)) {
                dx *= 0.25; // Gummiband an den Rändern
            }
            scrollX.setValue(-i * STEP + dx);
        },

        onPanResponderRelease: (_, g) => {
            if (isSwiping.current) return;
            const i = revealIndexRef.current;
            let target = i;
            if (g.dx < -SWIPE_THRESHOLD && i < playerCount - 1) target = i + 1;
            else if (g.dx > SWIPE_THRESHOLD && i > 0) target = i - 1;
            snapTo(target);
        },

        onPanResponderTerminate: () => snapTo(revealIndexRef.current),
    });
}, [playerCount]);

useEffect(() => {
    if (!showResult) {
        setAllRevealed(false);
        setShowResponse(false);
        setTypedChars(0); 
        logoHeight.setValue(256);
        logoOpacity.setValue(1);
        votingBarTranslateY.setValue(-300);
        voteButtonTranslateY.setValue(300);
    }
}, [showResult]);


const getCurrentDateTime = () => {
    const now = new Date();

    const date = now.toLocaleDateString(getDateLocale(language), {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
    });

    const time = now.toLocaleTimeString(getDateLocale(language), {
        hour: '2-digit',
        minute: '2-digit',
    });

    return t('evaluation.dateTime', { date, time });
};

const renderCardContent = (entry) => {
    const player = players[entry.originalIndex];
    const answer = entry.originalAnswer;
    const response = entry.response;
    const pColor = player?.color;
    const lightPColor = tinycolor(pColor).lighten(25).brighten(10).toHexString();
    const s = entry.stats;
    const stamp = allRevealed ? undefined : stampAnim;
    const stampActiveNow = stampActive && !allRevealed;
    const stampBox = stampActiveNow ? { overflow: 'visible', zIndex: 10 } : null;
    const typed = allRevealed ? Infinity : typedChars;

    return (
        <>
            {gameMode === 'Google Maps' && (
                <View style={styles.googleMapsInterface}>
                    
                    <View
                        style={[
                            styles.topBar,
                            { backgroundColor: lightPColor }
                        ]}
                    >
                        <View style={styles.titleRow}>
                            <Image
                                source={player?.image}
                                style={styles.playerImage}
                                resizeMode="contain"
                            />
                            <Text style={[styles.playerName, {color: pColor}]}>
                                {player?.name}
                            </Text>
                        </View>
                    </View>

                    <View style={styles.googleMapsContent}>
                        {/* Text oben */}
                        <View style={styles.googleMapsQuestionBox}>
                            <AutoSizeText
                                text={answer}
                                style={styles.googleMapsEvaluationText}
                                minFontSize={10}
                                maxFontSize={50}
                                visibleChars={typed}
                            />
                        </View>

                        {/* Datum */}
                        <Text style={styles.date}>
                            {getCurrentDateTime()}
                        </Text>

                        {/* Eingecheckt bei */}
                        <Text style={styles.googleMapsLabel}>
                            {t('evaluation.checkedIn')}
                        </Text>

                        {/* Ort */}
                        <View style={[styles.googleMapsAnswerBox, stampBox]}>
                            <View style={styles.googleMapsLocationRow}>
                                <Text style={styles.googleMapsPin}>📍</Text>
                                <View style={[styles.googleMapsLocationTextBox, stampBox]}>
                                    <AutoSizeText
                                        text = {response}
                                        style={styles.googleMapsLocation}
                                        minFontSize={10}
                                        maxFontSize={50}
                                        stamp={stamp}
                                        overflowVisible={stampActiveNow}
                                    />
                                </View>
                            </View>
                        </View>
                    </View>
                </View>
            )}
            {gameMode === 'Reddit' && (
                <View style={styles.redditInterface}>
                    <View style={styles.redditInner}>

                    {/* Reddit Post */}
                    <View style={styles.redditPost}>

                        <View style={styles.redditHeader}>
                            <Image
                                source={COLOR_IMAGES[8]}
                                style={styles.redditAvatar}
                                resizeMode="contain"
                            />

                            <View style={styles.redditHeaderText}>
                                <Text style={styles.redditUsername}>
                                    ████
                                </Text>

                                <Text
                                    style={styles.redditDate}
                                    numberOfLines={1}
                                    adjustsFontSizeToFit={true}
                                    minimumFontScale={0.6}
                                >
                                    {getCurrentDateTime()}
                                </Text>
                            </View>
                        </View>

                        <View style={[styles.redditPostTitleBox, stampBox]}>
                            <AutoSizeText
                                text = {response}
                                style={styles.redditPostTitle}
                                minFontSize={16}
                                maxFontSize={50}
                                stamp={stamp}
                                overflowVisible={stampActiveNow}
                            />
                        </View>

                        <View style={styles.redditActions}>
                            <Text style={styles.redditAction}>{t('evaluation.like')}</Text>
                            <Text style={styles.redditAction}>{t('evaluation.comment')}</Text>
                            <Text style={styles.redditAction}>{t('evaluation.share')}</Text>
                        </View>

                    </View>

                    <View style={styles.redditDivider} />

                    {/* Kommentar */}
                    <View style={styles.redditComment}>

                        <View style={styles.secondaryHeader}>
                            <Image
                                source={player?.image}
                                style={styles.redditSecondaryAvatar}
                                resizeMode="contain"
                            />
                            <View style={styles.redditCommentInfo}>
                                <Text style={[styles.redditSecondaryUsername, {color: pColor}]}>
                                    {player?.name}
                                </Text>

                                <View style={styles.redditCommentBox}>
                                    <AutoSizeText
                                        text={answer}
                                        style={styles.redditCommentText}
                                        minFontSize={10}
                                        maxFontSize={50}
                                        visibleChars={typed}
                                    />
                                </View>
                            </View>
                        </View>

                    </View>
                    </View>

                </View>
            )}
            {gameMode === 'Youtube' && (
                <View style={styles.youtubeInterface}>

                    {/* Video-Leiste mit Fortschrittsbalken */}
                    <View style={[styles.youtubeVideoBar, { backgroundColor: pColor }]}>
                        <Ionicons name="pause" size={28} color="#FFFFFF" paddingHorizontal='5' />
                        <Ionicons name="volume-high" size={28} color="#FFFFFF" paddingHorizontal='5' />
                        <View style={styles.youtubeProgressTrack}>
                            <View style={[styles.youtubeProgressFill, {backgroundColor: lightPColor}]} />
                            <View style={[styles.youtubeProgressThumb, {backgroundColor: lightPColor}]} />
                        </View>
                    </View>

                    {/* Titel + Stats */}
                    <View style={styles.youtubeTitleSection}>
                        <View style={[styles.youtubeTitleBox, stampBox]}>
                            <AutoSizeText
                                text={response}
                                style={styles.youtubeTitle}
                                minFontSize={10}
                                maxFontSize={50}
                                stamp={stamp}
                                overflowVisible={stampActiveNow}
                            />
                        </View>

                        <View style={styles.youtubeStatsRow}>
                            <Text style={styles.youtubeStatIcon}>👍</Text>
                            <Text style={styles.youtubeStatText}>{s.likes}</Text>

                            <Text style={styles.youtubeStatIcon}>👎</Text>
                            <Text style={styles.youtubeStatText}>{s.dislikes}</Text>

                            <Text style={styles.youtubeViewsText}>{t('evaluation.views', { views: s.views })}</Text>
                        </View>
                    </View>

                    {/* Kanal + Kommentar */}
                    <View style={styles.youtubeChannelSection}>
                        <Image
                            source={player?.image}
                            style={styles.youtubeChannelAvatar}
                            resizeMode="contain"
                        />

                        <View style={styles.youtubeChannelInfo}>
                            <Text style={[styles.youtubeChannelName, { color: pColor }]}>
                                {player?.name}
                            </Text>

                            <View style={styles.youtubeDescriptionBox}>
                                <AutoSizeText
                                    text={answer}
                                    style={styles.youtubeDescription}
                                    minFontSize={10}
                                    maxFontSize={50}
                                    visibleChars={typed}
                                />
                            </View>
                        </View>
                    </View>

                </View>
            )}
            {gameMode === 'LinkedIN' && (
                <View style={styles.linkedinInterface}>

                    {/* Header: Avatar + Name + "empfiehlt" + empfohlene Person/Sache */}
                    <View style={styles.linkedinHeader}>
                        <Image
                            source={player?.image}
                            style={styles.linkedinAvatar}
                            resizeMode="contain"
                        />

                        <View style={styles.linkedinHeaderText}>
                            <Text style={[styles.linkedinName, { color: pColor }]}>
                                {player?.name}
                            </Text>
                            <Text style={styles.linkedinRecommends}>
                                {t('evaluation.recommends')}
                            </Text>

                            <View style={[styles.linkedinSubjectBox, stampBox]}>
                                <AutoSizeText
                                    text={response}
                                    style={styles.linkedinSubject}
                                    minFontSize={10}
                                    maxFontSize={50}
                                    stamp={stamp}
                                    overflowVisible={stampActiveNow}
                                />
                            </View>
                        </View>
                    </View>

                    {/* Zitat-Box */}
                    <View style={[styles.linkedinQuoteBox, { backgroundColor: pColor }]}>
                        <Text style={styles.linkedinQuoteMark}>❝</Text>

                        <View style={styles.linkedinQuoteTextBox}>
                            <AutoSizeText
                                text={answer}
                                style={styles.linkedinQuoteText}
                                minFontSize={10}
                                maxFontSize={50}
                                visibleChars={typed}
                            />
                        </View>

                        <Text style={[styles.linkedinQuoteMark, styles.linkedinQuoteMarkEnd]}>❞</Text>
                    </View>

                </View>
            )}
            {gameMode === 'Tagesschau' && (
                <View style={styles.tagesschauInterface}>

                    {/* Navigationsleiste */}
                    <View style={styles.tagesschauNavBar}>
                        <View style={[styles.tagesschauLogoBox, { backgroundColor: lightPColor }]}>
                            <Text style={[styles.tagesschauLogoNews, { color: pColor }]}>
                                NEWS
                            </Text>
                            <Text style={styles.tagesschauLogoToday}>
                                Today
                            </Text>
                        </View>

                        <View style={[styles.tagesschauNavItems, { backgroundColor: pColor }]}>
                            <Text style={styles.tagesschauNavItem}>{t('evaluation.navWorld')}</Text>
                            <Text style={styles.tagesschauNavItem}>{t('evaluation.navMoney')}</Text>
                            <Text style={styles.tagesschauNavItem}>{t('evaluation.navFood')}</Text>
                        </View>
                    </View>

                    {/* Schlagzeile + Datum */}
                    <View style={styles.tagesschauHeadlineSection}>
                        <View style={[styles.tagesschauHeadlineBox, stampBox]}>
                            <AutoSizeText
                                text={response}
                                style={styles.tagesschauHeadline}
                                minFontSize={16}
                                maxFontSize={50}
                                stamp={stamp}
                                overflowVisible={stampActiveNow}
                            />
                        </View>

                        <Text style={styles.tagesschauDate}>
                            {getCurrentDateTime()}
                        </Text>
                    </View>

                    {/* Kommentar */}
                    <View style={styles.tagesschauCommentSection}>
                        <Image
                            source={player?.image}
                            style={styles.tagesschauAvatar}
                            resizeMode="contain"
                        />

                        <View style={styles.tagesschauCommentInfo}>
                            <Text style={[styles.tagesschauUsername, { color: pColor }]}>
                                {player?.name}
                            </Text>

                            <View style={styles.tagesschauCommentBox}>
                                <AutoSizeText
                                    text={answer}
                                    style={styles.tagesschauCommentText}
                                    minFontSize={16}
                                    maxFontSize={30}
                                    visibleChars={typed}
                                />
                            </View>
                        </View>
                    </View>

                </View>
            )}
            {gameMode === 'Gutefrage.net' && (
                <View style={styles.gutefrageInterface}>

                    {/* Header */}
                    <View style={[styles.gutefrageHeader, { backgroundColor: pColor }]}>
                        <Text style={[styles.gutefrageHeaderTitle, {color: lightPColor}]}>
                            {t('evaluation.askPlayer', { name: player?.name })}
                        </Text>
                    </View>

                    {/* Frage-Box */}
                    <View style={styles.gutefrageQuestionCard}>
                        <View style={[styles.gutefrageTimeBar, { backgroundColor: lightPColor }]}>
                            <Text style={styles.gutefrageTimeText}>
                                {t('evaluation.askedAgo', { hours: s.hoursAgo })}
                            </Text>
                        </View>

                        <View style={styles.gutefrageQuestionRow}>
                            <View style={styles.gutefrageVotes}>
                                <Ionicons name="thumbs-up" size={26} color="#AAAAAA" style={{ marginBottom: 10 }} />
                                <Text style={styles.gutefrageVoteCount}>{s.votes}</Text>
                                <Ionicons name="thumbs-down" size={26} color="#AAAAAA" style={{ marginTop: 10 }} />
                            </View>

                            <View style={[styles.gutefrageQuestionBox, stampBox]}>
                                <AutoSizeText
                                    text={response}
                                    style={styles.gutefrageQuestionText}
                                    minFontSize={10}
                                    maxFontSize={50}
                                    verticalAlign='center'
                                    stamp={stamp}
                                    overflowVisible={stampActiveNow}
                                />
                            </View>
                        </View>
                    </View>

                    {/* Antwort */}
                    <View style={styles.gutefrageAnswerSection}>
                        <Image
                            source={player?.image}
                            style={styles.gutefrageAvatar}
                            resizeMode="contain"
                        />

                        <View style={styles.gutefrageAnswerInfo}>
                            <Text style={[styles.gutefrageAnswerName, { color: pColor }]}>
                                {player?.name}
                            </Text>

                            <View style={styles.gutefrageAnswerBox}>
                                <AutoSizeText
                                    text={answer}
                                    style={styles.gutefrageAnswerText}
                                    minFontSize={10}
                                    maxFontSize={50}
                                    visibleChars={typed}
                                />
                            </View>
                        </View>
                    </View>

                </View>
            )}
            {gameMode === 'GoFundMe' && (
                <View style={styles.gofundmeInterface}>

                    {/* Header */}
                    <View style={[styles.gofundmeHeader, { backgroundColor: pColor }]}>
                        <View style={styles.gofundmeLogoBox}>
                            <Text style={styles.gofundmeLogoGo}>Go</Text>
                            <Text style={styles.gofundmeLogoFundMe}>FundMe</Text>
                        </View>

                        <Ionicons name="menu" size={30} color="#FFFFFF" />
                    </View>

                    {/* Titel */}
                    <View style={styles.gofundmeTitleSection}>
                        <View style={[styles.gofundmeTitleBox, stampBox]}>
                            <AutoSizeText
                                text={response}
                                style={styles.gofundmeTitle}
                                minFontSize={10}
                                maxFontSize={50}
                                stamp={stamp}
                                overflowVisible={stampActiveNow}
                            />
                        </View>
                    </View>

                    {/* Stats + Button */}
                    <View style={styles.gofundmeStatsRow}>
                        <View style={styles.gofundmeStatBlock}>
                            <Text style={[styles.gofundmeStatValue, { color: pColor }]}>
                                {t('evaluation.funds', { amount: s.funds })}
                            </Text>
                            <Text style={styles.gofundmeStatLabel}>
                                {t('evaluation.raised')}
                            </Text>
                        </View>

                        <View style={styles.gofundmeStatBlock}>
                            <Text style={[styles.gofundmeStatValue, { color: pColor }]}>
                                {s.supporters}
                            </Text>
                            <Text style={styles.gofundmeStatLabel}>
                                {t('evaluation.supporters')}
                            </Text>
                        </View>

                        <View style={[styles.gofundmeButton, { backgroundColor: lightPColor }]}>
                            <Text style={styles.gofundmeButtonText}>
                                {t('evaluation.helpNow')}
                            </Text>
                        </View>
                    </View>

                    {/* Kommentar */}
                    <View style={styles.gofundmeCommentSection}>
                        <Image
                            source={player?.image}
                            style={styles.gofundmeAvatar}
                            resizeMode="contain"
                        />

                        <View style={styles.gofundmeCommentInfo}>
                            <Text style={[styles.gofundmeName, { color: pColor }]}>
                                {player?.name}
                            </Text>

                            <View style={styles.gofundmeCommentBox}>
                                <AutoSizeText
                                    text={answer}
                                    style={styles.gofundmeCommentText}
                                    minFontSize={10}
                                    maxFontSize={50}
                                    visibleChars={typed}
                                />
                            </View>
                        </View>
                    </View>

                </View>
            )}
            {gameMode === 'Twitter' && (
                <View style={styles.twitterInterface}>

                    {/* Header: Avatar + Name + Text */}
                    <View style={styles.twitterHeader}>
                        <Image
                            source={player?.image}
                            style={styles.twitterAvatar}
                            resizeMode="contain"
                        />

                        <View style={styles.twitterHeaderInfo}>
                            <Text style={[styles.twitterName, { color: pColor }]}>
                                {player?.name}
                            </Text>

                            <View style={styles.twitterTextBox}>
                                <AutoSizeText
                                    text={answer}
                                    style={styles.twitterText}
                                    minFontSize={10}
                                    maxFontSize={40}
                                    visibleChars={typed}
                                />
                            </View>
                        </View>
                    </View>

                    {/* Hashtag */}
                    <View style={[styles.twitterHashtagBox, stampBox]}>
                        <AutoSizeText
                            text={response}
                            style={[styles.twitterHashtag, { color: pColor}]}
                            minFontSize={10}
                            maxFontSize={40}
                            stamp={stamp}
                            overflowVisible={stampActiveNow}
                        />
                    </View>

                    {/* Stats */}
                    <View style={styles.twitterStatsRow}>
                        <View style={styles.twitterStatBlock}>
                            <Ionicons name="arrow-undo-outline" size={22} color="#AAAAAA" />
                            <Text style={styles.twitterStatText}>{s.replies}</Text>
                        </View>

                        <View style={styles.twitterStatBlock}>
                            <Ionicons name="repeat-outline" size={22} color="#AAAAAA" />
                            <Text style={styles.twitterStatText}>{s.retweets}</Text>
                        </View>

                        <View style={styles.twitterStatBlock}>
                            <Ionicons name="heart-outline" size={22} color="#AAAAAA" />
                            <Text style={styles.twitterStatText}>{s.hearts}</Text>
                        </View>
                    </View>

                </View>
            )}
            {gameMode === 'Ebay' && (
                <View style={styles.ebayInterface}>

                    {/* Suchleiste */}
                    <View style={[styles.ebaySearchBar, { backgroundColor: pColor }]}>
                        <View style={styles.ebaySearchInput}>
                            <Text style={styles.ebaySearchPlaceholder}>{t('evaluation.search')}</Text>

                            <View style={[styles.ebaySearchButton, {backgroundColor: lightPColor}]}>
                                <Ionicons name="search" size={20} color="#FFFFFF" />
                            </View>
                        </View>

                        <Ionicons name="cart-outline" size={30} color="#FFFFFF" style={{ marginLeft: 15 }} />
                    </View>

                    {/* Titel */}
                    <View style={styles.ebayTitleSection}>
                        <View style={[styles.ebayTitleBox, stampBox]}>
                            <AutoSizeText
                                text={response}
                                style={styles.ebayTitle}
                                minFontSize={10}
                                maxFontSize={40}
                                stamp={stamp}
                                overflowVisible={stampActiveNow}
                            />
                        </View>
                    </View>

                    {/* Sterne + Menge + Warenkorb-Button */}
                    <View style={styles.ebayActionRow}>
                        <View style={styles.ebayStars}>
                            {[1, 2, 3, 4, 5].map((i) => (
                                <Ionicons
                                    key={i}
                                    name={i <= s.rating ? 'star' : 'star-outline'}
                                    size={22}
                                    color={i <= s.rating ? '#F5C518' : '#CCCCCC'}
                                    style={{ marginRight: 2 }}
                                />
                            ))}
                        </View>

                        <View style={styles.ebayCartButton}>
                            <Text style={styles.ebayCartButtonText}>{t('evaluation.addToCart')}</Text>
                        </View>
                    </View>

                    {/* Kommentar */}
                    <View style={styles.ebayCommentSection}>
                        <Image
                            source={player?.image}
                            style={styles.ebayAvatar}
                            resizeMode="contain"
                        />

                        <View style={styles.ebayCommentInfo}>
                            <Text style={[styles.ebayName, { color: pColor }]}>
                                {player?.name}
                            </Text>

                            <View style={styles.ebayCommentBox}>
                                <AutoSizeText
                                    text={answer}
                                    style={styles.ebayCommentText}
                                    minFontSize={10}
                                    maxFontSize={35}
                                    visibleChars={typed}
                                />
                            </View>
                        </View>
                    </View>

                </View>
            )}
            {gameMode === 'Facebook' && (
                <View style={styles.facebookInterface}>

                    {/* Bild: volle verfügbare Breite, Höhe aus dem Seitenverhältnis */}
                    <View
                        style={styles.facebookImageArea}
                        onLayout={(e) => setFacebookImageWidth(e.nativeEvent.layout.width)}
                    >
                        <Image
                            source={entry.image}
                            style={[
                                styles.facebookImage,
                                { width: facebookImageWidth, height: facebookImageWidth * 0.6 },
                            ]}
                            resizeMode="contain"
                        />
                    </View>

                    {/* Bildunterschrift */}
                    <View style={styles.facebookCaptionSection}>
                        <Image
                            source={player?.image}
                            style={styles.facebookAvatar}
                            resizeMode="contain"
                        />

                        <View style={styles.facebookCaptionInfo}>
                            <Text style={[styles.facebookName, { color: pColor }]}>
                                {player?.name}
                            </Text>

                            <View style={[styles.facebookCaptionBox, stampBox]}>
                                <AutoSizeText
                                    text={response}
                                    style={styles.facebookCaptionText}
                                    minFontSize={10}
                                    maxFontSize={35}
                                    stamp={stamp}
                                    overflowVisible={stampActiveNow}
                                />
                            </View>
                        </View>
                    </View>

                    {/* Likes + Aktionen */}
                    <View style={styles.facebookActionRow}>
                        <View style={styles.facebookLikes}>
                            <View style={[styles.facebookLikeIcon, { backgroundColor: pColor }]}>
                                <Ionicons name="thumbs-up" size={14} color="#FFFFFF" />
                            </View>
                            <Text style={styles.facebookLikesText}>{s.facebookLikes}</Text>
                        </View>

                        <View style={styles.facebookActions}>
                            <Ionicons name="chatbubble-outline" size={22} color="#AAAAAA" />
                            <Ionicons name="share-social-outline" size={22} color="#AAAAAA" style={{ marginLeft: 15 }} />
                        </View>
                    </View>

                </View>
            )}
        </>
    );
};

const renderTallyOverlay = (orderIdx) => {
    const votes = cardVotes[orderIdx];

    return (
        <View pointerEvents="none" style={styles.tallyFlames}>
            <View style={styles.tallyFlamesPill}>
                {votes === 0 ? (
                    <Text style={styles.tallyNoVotes}>{t('evaluation.noVotes')}</Text>
                ) : (
                    Array.from({ length: votes }).map((_, j) => (
                        <Animated.Text
                            key={j}
                            style={[
                                styles.tallyFlame,
                                {
                                    opacity: flameScales[j],
                                    transform: [{ scale: flameScales[j] }],
                                },
                            ]}
                        >
                            👍
                        </Animated.Text>
                    ))
                )}
            </View>
        </View>
    );
};

if (showResult) {
    return (
        <View style={[styles.resultContainer, { backgroundColor: primaryColor }]}>
            <View style={styles.resultScreen}>
                <SafeAreaView style={styles.resultContent}>

                    <Animated.View
                        style={{
                            width: '90%',
                            height: logoHeight,
                            opacity: logoOpacity,
                            overflow: 'hidden',
                        }}
                    >
                        <Image
                            source={currentLogo}
                            style={{ width: '100%', height: 256 }}
                            resizeMode="contain"
                        />
                    </Animated.View>


                    {/* Evaluation + voterBox als EINEN unteren Block */}
                    <View style={styles.bottomContent}>

                        <View
                            {...(allRevealed && !tallyActive ? panResponder.panHandlers : {})}
                            style={styles.carouselWrapper}
                        >
                            {evaluationOrder.map((orderIdx, i) => {
                                const visible = allRevealed
                                    ? tallyActive || Math.abs(i - revealIndex) <= 1
                                    : i === currentPlayerIndex;

                                if (!visible) return null;

                                return (
                                    <Animated.View
                                        key={i}
                                        style={[
                                            styles.evaluationBox,
                                            styles.carouselCard,
                                            {
                                                backgroundColor: secondaryColor,
                                                transform: [
                                                    {
                                                        translateX: allRevealed
                                                            ? cardX[i]
                                                            : resultTranslateX
                                                    },
                                                    { scale: pressScale },
                                                    { translateX: shakeX },
                                                ],
                                            },
                                        ]}
                                    >
                                        <Pressable
                                            style={{
                                                width: '100%',
                                                height: '100%',
                                            }}
                                            disabled={
                                                !allRevealed ||
                                                votingDone ||
                                                i !== revealIndex ||
                                                (isOnline && hasVoted)
                                            }
                                            onPress={() => {
                                                handleVote();
                                            }}
                                        >
                                            {renderCardContent(evaluationData[orderIdx])}
                                        </Pressable>
                                    </Animated.View>
                                );
                            })}

                            {tallyActive && tallyIndex >= 0 && (
                                <Animated.View
                                    pointerEvents="none"
                                    style={[
                                        styles.tallyOverlay,
                                        {
                                            transform: [
                                                { translateX: cardX[tallyIndex] }
                                            ],
                                        },
                                    ]}
                                >
                                    {renderTallyOverlay(
                                        evaluationOrder[tallyIndex]
                                    )}
                                </Animated.View>
                            )}

                            <Animated.View
                                pointerEvents="none"
                                style={[
                                    styles.voteStamp,
                                    {
                                        opacity: stampOpacity,
                                        transform: [
                                            { scale: stampScale },
                                        ],
                                    },
                                ]}
                            >
                                <LottieView
                                    ref={thumbsUpLottieRef}
                                    source={thumbsUp}
                                    autoPlay={false}
                                    loop={false}
                                    style={styles.voteStampLottie}
                                />
                            </Animated.View>
                        </View>
                        {allRevealed && (
                    <Animated.View style={[styles.voteButtonContainer, { transform: [
                        { translateY: voteButtonTranslateY },
                    ]}]}>
                        {tallyActive ? (
                            <Animated.View
                                style={[
                                    styles.tallyPointsBox,
                                    {
                                        opacity: pointsAnim,
                                        transform: [{
                                            translateY: pointsAnim.interpolate({
                                                inputRange: [0, 1],
                                                outputRange: [30, 0],
                                            }),
                                        }],
                                    },
                                ]}
                            >
                                {/* Einmalige Überschrift */}
                                <Text style={styles.tallyLabel}>
                                    {t('evaluation.score')}
                                </Text>

                                {/* Spieler */}
                                {[
                                    {
                                        player: tallyResponseAuthor,
                                        points: tallyVotes * POINTS_PER_VOTE,
                                        primary: true,
                                    },
                                    {
                                        player: tallyAnswerAuthor,
                                        points: tallyVotes * POINTS_PER_BURN,
                                        primary: false,
                                    },
                                ].map(({ player, points, primary }, k) => (
                                    <View key={k} style={styles.tallyChip}>
                                        <Text
                                            style={[
                                                primary
                                                    ? styles.tallyChipNamePrimary
                                                    : styles.tallyChipNameSecondary,
                                                { color: player?.color },
                                            ]}
                                            numberOfLines={1}
                                        >
                                            {player?.name}
                                        </Text>

                                        <Text
                                            style={
                                                primary
                                                    ? styles.tallyChipPointsPrimary
                                                    : styles.tallyChipPointsSecondary
                                            }
                                        >
                                            +{Math.round(points * countProgress)}
                                        </Text>
                                    </View>
                                ))}
                            </Animated.View>
                        ) : (
                        <View style={styles.voterBox}>
                            <Image
                                source={voter?.image}
                                style={styles.voterAvatar}
                                resizeMode="contain"
                            />

                            <View style={styles.voterInfo}>
                                <Text style={styles.voterLabel} numberOfLines={1}>
                                    {votingDone
                                        ? t('evaluation.allVotesCast')
                                        : isOnline && hasVoted
                                            ? t('game.waitForPlayers')
                                            : isOnline && voteTimeUp
                                                ? t('evaluation.timeUp')
                                            : isOwnCard
                                                ? t('evaluation.ownCard')
                                                : t('evaluation.yourTurn')}
                                </Text>
                                <Text
                                    style={[styles.voterName, { color: voter?.color }]}
                                    numberOfLines={1}
                                >
                                    {voter?.name}
                                </Text>

                                <View style={styles.fireRow}>
                                    {Array.from({ length: isOnline ? 1 : playerCount }).map((_, i) => (
                                        <Text
                                            key={i}
                                            style={[
                                                styles.fireToken,
                                                (isOnline ? hasVoted : i < votesCast) && styles.fireTokenUsed,
                                                ]}
                                        >
                                            👍
                                        </Text>
                                    ))}
                                </View>
                            </View>

                            {showVoteTimer && (
                                <View style={styles.voteTimer}>
                                    <Svg width={VOTE_TIMER_SIZE} height={VOTE_TIMER_SIZE}>
                                        <Circle
                                            cx={VOTE_TIMER_SIZE / 2}
                                            cy={VOTE_TIMER_SIZE / 2}
                                            r={VOTE_TIMER_RADIUS}
                                            stroke="rgba(0,0,0,0.1)"
                                            strokeWidth={VOTE_TIMER_STROKE}
                                            fill="none"
                                        />
                                        <AnimatedCircle
                                            cx={VOTE_TIMER_SIZE / 2}
                                            cy={VOTE_TIMER_SIZE / 2}
                                            r={VOTE_TIMER_RADIUS}
                                            stroke={voter?.color}
                                            strokeWidth={VOTE_TIMER_STROKE}
                                            fill="none"
                                            strokeLinecap="round"
                                            strokeDasharray={VOTE_TIMER_CIRCUMFERENCE}
                                            strokeDashoffset={voteRingOffset}
                                            rotation="-90"
                                            origin={`${VOTE_TIMER_SIZE / 2}, ${VOTE_TIMER_SIZE / 2}`}
                                        />
                                    </Svg>
                                    <Text style={styles.voteTimerText}>{voteSecondsLeft}</Text>
                                </View>
                            )}
                        </View>
                        )}
                    </Animated.View>
                )}

                    </View>

                </SafeAreaView>
            </View>
                {allRevealed && (
                    <Animated.View
                        style={[
                            styles.votingBar,
                            {
                                transform: [
                                    { translateY: votingBarTranslateY },
                                ],
                            },
                        ]}
                    >
                        <Text style={styles.votingBarText}>
                            {tallyActive
                                ? t('evaluation.votesCounted')
                                : t('evaluation.voteFor')}
                        </Text>
                    </Animated.View>
                )}
        </View>
    );
}


}

// ── Shared / Grundgerüst ─────────────────────────────
const sharedStyles = {
screenContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
},

card: {
    width: '80%',
    height: 520,

    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 20,
    overflow: 'hidden',

    shadowColor: '#000',
    shadowOffset: {
        width: 0,
        height: 10,
    },
    shadowOpacity: 0.25,
    shadowRadius: 15,
},

evaluationBox: {
    width: '90%',

    backgroundColor: '#FFFFFF',

    borderRadius: 30,

    padding: 0,

    justifyContent: 'flex-start',
    alignItems: 'stretch',

    overflow: 'hidden',

    shadowColor: '#000',
    shadowOffset: {
        width: 0,
        height: 4,
    },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 5,
},

btn: {
    position: 'absolute',
    paddingVertical: 24,
    paddingHorizontal: 24,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
},
btnSecondary: {
    backgroundColor: '#3799d1',
    borderWidth: 1,
    borderColor: '#e5e5ea',
    marginTop: 'auto',
},
btnText: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: 'bold',
    letterSpacing: 2,
    textAlign: 'center',
},

resultContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#ffffff',
},

resultContent: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
},

resultScreen: {
    flex: 1,
    width: '100%',
},

bottomContent: {
    width: '100%',
    alignItems: 'center',

    marginTop: 5,
},

votingBar: {
    position: 'absolute',
    top: 80,
    left: 0,
    right: 0,
    height: 90,

    backgroundColor: '#000000',

    justifyContent: 'center',
    alignItems: 'center',


    zIndex: 100,
    elevation: 10,

    borderBottomWidth: 6,
    borderTopWidth: 6,
    borderColor: '#E5E5E5'
},

votingBarText: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '900',
    textAlign: 'center',
},

voteButtonContainer: {
    width: '100%',
    alignItems: 'center',
    flexShrink: 0,
},

voterBox: {
    width: '90%',
    height: 100,

    backgroundColor: '#FFFFFF',
    borderRadius: 20,

    marginTop: 20,

    paddingHorizontal: 16,
    paddingVertical: 14,

    flexDirection: 'row',
    alignItems: 'center',

    flexShrink: 0,
},

voterAvatar: {
    width: 56,
    height: 56,
    marginRight: 12,
},

voterInfo: {
    flex: 1,
    minWidth: 0,
},

voterLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#AAAAAA',
},

voterName: {
    fontSize: 24,
    fontWeight: '900',
},

voteStamp: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
},

voteStampLottie: {
    width: 180,
    height: 180,
},

voteTimer: {
    marginLeft: 10,
    alignItems: 'center',
    justifyContent: 'center',
},

voteTimerText: {
    position: 'absolute',
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1c1c1e',
},

fireRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 4,
},

fireToken: {
    fontSize: 20,
    marginRight: 3,
},

fireTokenUsed: {
    opacity: 0.2,
},

carouselWrapper: {
    width: '100%',
    height: 500,

    position: 'relative',
    overflow: 'visible',

    flexShrink: 0,
},

carouselCard: {
    position: 'absolute',
    top: 0,
    left: '5%',
    width: '90%',
    height: '100%',
    marginTop: 0,
    marginBottom: 0,
},

tallyOverlay: {
    position: 'absolute',
    top: 0,
    left: '5%',
    width: '90%',
    height: '100%',
},

tallyFlames: {
    position: 'absolute',
    top: -10,
    right: -10,
},

tallyFlamesPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgb(83, 83, 83)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 4,
},

tallyFlame: {
    fontSize: 30,
    marginHorizontal: 2,
},

tallyNoVotes: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '900',
},

tallyPointsBox: {
    width: '90%',
    height: 120,
    marginTop: 20,

    backgroundColor: '#FFFFFF',
    borderRadius: 20,

    paddingVertical: 8,
    paddingHorizontal: 10,

    flexDirection: 'column',
    alignItems: 'stretch',
    justifyContent: 'center',

    overflow: 'hidden',
},

tallyChip: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',

    paddingHorizontal: 14,
    paddingVertical: 2,
},

tallyChipNamePrimary: {
    flex: 1,
    fontSize: 30,
    fontWeight: '900',
},

tallyChipNameSecondary: {
    flex: 1,
    fontSize: 20,
    fontWeight: '900',
},

tallyChipPointsPrimary: {
    fontSize: 36,
    fontWeight: '900',
    color: '#000000',
},

tallyChipPointsSecondary: {
    fontSize: 28,
    fontWeight: '900',
    color: '#000000',
},

tallyLabel: {
    fontSize: 16,
    fontWeight: '800',
    color: '#999999',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    textAlign: 'left',
    marginLeft: 14,
    marginTop: 5,
},

circleWrapper: {
    width: '100%',
    height: 300,
    overflow: 'hidden',
    marginTop: 10,
},

halfCircle: {
    position: 'absolute',
    top: 45,
    left: '-20%',
    width: '140%',
    aspectRatio: 1,
    borderRadius: 9999,
},

circleBack: {
    position: 'absolute',
    top: 0,
    left: '-20%',
    width: '140%', 
    aspectRatio: 1,
    borderRadius: 9999,
},
darkOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 9999,
    backgroundColor: 'rgba(0,0,0,0.22)',
},

resultBtn: {
    top: 90,
    alignSelf: 'center',
},

logoBox: {
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: 20,
},

circleBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
},

};

// ── Google Maps ──────────────────────────────────────
const googleMapsStyles = {
googleMapsInterface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    overflow: 'hidden',
    },

googleMapsContent: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 20,
},

date: {
    fontSize: 20,
    fontWeight: '700',
    color: '#AAAAAA',
    marginTop: 15,
},

googleMapsLabel: {
    fontSize: 20,
    fontWeight: '700',
    color: '#AAAAAA',
    marginTop: 10,
},

googleMapsLocation: {
    fontWeight: '900',
    color: '#000000',
},

googleMapsQuestionBox: {
    width: '100%',
    flex: 3,
    overflow: 'hidden',
},

googleMapsAnswerBox: {
    width: '100%',
    flex: 2,
    overflow: 'hidden',
},

googleMapsLocationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flex: 1,
    marginTop: 10,
    marginBottom: 10,
},

googleMapsLocationTextBox: {  
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',
    overflow: 'hidden',
},

googleMapsEvaluationText: {
    fontSize: 42,
    fontWeight: '900',
    color: '#1c1c1e',
    textAlign: 'left',
},

googleMapsPin: {
    fontSize: 36,
    marginRight: 10,
},

topBar: {
    width: '100%',
    height: 80,
},

titleRow: {
    width: '100%',
    flexDirection: 'row',
    height: 80,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingHorizontal: 10,
},

playerImage: {
    width: 70,
    height: 70,
    marginRight: 10,
},

playerName: {
    fontSize: 38,
    fontWeight: 'bold',
},

};

// ── Reddit ───────────────────────────────────────────
const redditStyles = {
redditInterface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#E5E5E5',
    borderRadius: 30,
    overflow: 'hidden',
},

redditInner: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
},

redditPost: {
    padding: 20,
    flex: 3,
},

redditHeader: {
    flexDirection: 'row',
    alignItems: 'center',
},

secondaryHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flex: 1,
},

redditAvatar: {
    width: 90,
    height: 90,
    marginRight: 15,
},

redditSecondaryAvatar: {
    paddingTop: 5,
    width: 65,
    height: 65,
    marginRight: 10,
},

redditHeaderText: {
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
},

redditUsername: {
    fontSize: 32,
    fontWeight: '900',
    color: '#555555',
},

redditSecondaryUsername: {
    fontSize: 32,
    fontWeight: '900',
    color: '#555555',
},

redditDate: {
    fontSize: 18,
    fontWeight: '700',
    color: '#AAAAAA',
    marginTop: 4,
    flexShrink: 1,
    lineHeight: 24,
},

redditPostTitle: {
    fontWeight: '900',
    color: '#000000',
},

redditPostTitleBox: {
    width: '100%',
    flex: 1,
    marginTop: 10,
    overflow: 'hidden',
},

redditActions: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 25,
},

redditAction: {
    fontSize: 20,
    fontWeight: '700',
    color: '#AAAAAA',
},

redditDivider: {
    width: '100%',
    height: 10,
    backgroundColor: '#E5E5E5',
},

redditComment: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 20,
    paddingTop: 5,
    paddingBottom: 10,
    flex: 2,
},

redditCommentBox: {
    width: '100%',
    flex: 1,
    overflow: 'hidden',
},

redditCommentInfo: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch', 
    marginLeft: 5,
},

redditCommentText: {
    fontWeight: '900',
    color: '#000000',
    textAlign: 'left',
},

};

// ── YouTube ──────────────────────────────────────────
const youtubeStyles = {
youtubeInterface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    overflow: 'hidden',
},

youtubeVideoBar: {
    width: '100%',
    height: 80,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
},

youtubeProgressTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(0,0,0,0.25)',
    marginLeft: 10,
    justifyContent: 'center',
},

youtubeProgressFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: '75%',
    borderRadius: 3,
},

youtubeProgressThumb: {
    position: 'absolute',
    left: '75%',
    marginLeft: -10,
    width: 20,
    height: 20,
    borderRadius: 10,
},

youtubeTitleSection: {
    width: '100%',
    flex: 3,
    paddingHorizontal: 15,
    paddingTop: 15,
    paddingBottom: 15,
    borderBottomWidth: 8,
    borderBottomColor: '#E5E5E5',
},

youtubeTitleBox: {
    width: '100%',
    flex: 1,
    overflow: 'hidden',
},

youtubeTitle: {
    fontWeight: '900',
    color: '#000000',
},

youtubeStatsRow: {
    width: '100%',
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
},

youtubeStatIcon: {
    fontSize: 22,
    marginRight: 4,
},

youtubeStatText: {
    fontSize: 20,
    fontWeight: '700',
    color: '#555555',
    marginRight: 15,
},

youtubeViewsText: {
    fontSize: 20,
    fontWeight: '700',
    color: '#AAAAAA',
    marginLeft: 'auto',
},

youtubeChannelSection: {
    width: '100%',
    flex: 2,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 15,
    paddingTop: 15,
    paddingBottom: 10,
},

youtubeChannelAvatar: {
    width: 60,
    height: 60,
    marginRight: 15,
    borderRadius: 8,
},

youtubeChannelInfo: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',  
},

youtubeChannelName: {
    fontSize: 26,
    fontWeight: '900',
},

youtubeDescriptionBox: {
    width: '100%',
    flex: 1,
    marginTop: 5,
    overflow: 'hidden',
},

youtubeDescription: {
    fontWeight: '900',
    color: '#000000',
},

};

// ── LinkedIn ─────────────────────────────────────────
const linkedinStyles = {
linkedinInterface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    overflow: 'hidden',
},

linkedinHeader: {
    width: '100%',
    height: '40%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 20,
},

linkedinAvatar: {
    width: 70,
    height: 70,
    marginRight: 20,
},

linkedinHeaderText: {
    flex: 1,
    alignSelf: 'stretch', 
    minWidth: 0,
},

linkedinName: {
    fontSize: 28,
    fontWeight: '900',
},

linkedinRecommends: {
    fontSize: 22,
    fontWeight: '700',
    color: '#000000',
    marginTop: 2,
},

linkedinSubjectBox: {
    width: '100%',
    flex: 1,
    marginTop: 5,
    overflow: 'hidden',
},

linkedinSubject: {
    fontWeight: '900',
    color: '#000000',
},

linkedinQuoteBox: {
    width: '90%',
    height: '55%',
    paddingHorizontal: 25,
    paddingVertical: 15,
    justifyContent: 'center',
    alignSelf: 'center',
    borderRadius: 20,
    marginTop: 0,
    marginBottom: 20,
},

linkedinQuoteMark: {
    fontSize: 40,
    lineHeight: 40,
    height: 40,
    color: 'rgba(255,255,255,0.4)',
    fontWeight: '900',
},

linkedinQuoteMarkEnd: {
    alignSelf: 'flex-end',
    marginBottom: -10,
},

linkedinQuoteTextBox: {
    width: '100%',
    flex: 1,
    marginVertical: 5,
    overflow: 'hidden',
},

linkedinQuoteText: {
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
},

};

// ── Tagesschau ───────────────────────────────────────
const tagesschauStyles = {
tagesschauInterface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    overflow: 'hidden',
},

tagesschauNavBar: {
    width: '100%',
    height: 70,
    flexDirection: 'row',
    alignItems: 'stretch',
},

tagesschauLogoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
},

tagesschauLogoNews: {
    fontSize: 26,
    fontWeight: '900',
    marginRight: 6,
},

tagesschauLogoToday: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFFFFF',
},

tagesschauNavItems: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    minWidth: 0,
    paddingHorizontal: 10,
},

tagesschauNavItem: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
},

tagesschauHeadlineSection: {
    width: '100%',
    height: 230,
    paddingHorizontal: 20,
    paddingTop: 15,
    paddingBottom: 10,
    borderBottomWidth: 8,
    borderBottomColor: '#E5E5E5',
},

tagesschauHeadlineBox: {
    width: '100%',
    height: 180,
    overflow: 'hidden',
},

tagesschauHeadline: {
    fontWeight: '900',
    color: '#000000',
},

tagesschauDate: {
    fontSize: 20,
    fontWeight: '700',
    color: '#AAAAAA',
    marginTop: -5,
    marginBottom: 20,
},

tagesschauCommentSection: {
    width: '100%',
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 15,
    marginBottom: 10,
},

tagesschauAvatar: {
    width: 60,
    height: 60,
    marginRight: 15,
},

tagesschauCommentInfo: {
    flex: 1,
    alignSelf: 'stretch',
    minWidth: 0,
},

tagesschauUsername: {
    fontSize: 26,
    fontWeight: '900',
},

tagesschauCommentBox: {
    width: '100%',
    flex: 1,
    marginTop: 0,
    marginBottom: 5,
    overflow: 'hidden',
},

tagesschauCommentText: {
    fontWeight: '900',
    color: '#000000',
},

};

// ── Gutefrage.net ────────────────────────────────────
const gutefrageStyles = {
gutefrageInterface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    overflow: 'hidden',
},

gutefrageHeader: {
    width: '100%',
    height: 90,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
},

gutefrageHeaderTitle: {
    flex: 1,
    fontSize: 28,
    fontWeight: '900',
    color: '#FFFFFF',
    minWidth: 0,
},

gutefrageQuestionCard: {
    width: '100%',
    flex: 2,
    minHeight: 150,
    paddingHorizontal: 20,
    paddingTop: 15,
    paddingBottom: 10,
},

gutefrageTimeBar: {
    width: '100%',
    height: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
},

gutefrageTimeText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
},

gutefrageQuestionRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#DDDDDD',
    borderTopWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 10,
},

gutefrageVotes: {
    width: 60,
    alignItems: 'center',
    marginRight: 10,
},

gutefrageVoteCount: {
    fontSize: 20,
    fontWeight: '900',
    color: '#000000',
    marginVertical: 2,
},

gutefrageQuestionBox: {
    flex: 1,
    alignSelf: 'stretch',
    overflow: 'hidden',
    minWidth: 0,
},

gutefrageQuestionText: {
    fontWeight: '900',
    color: '#000000',
},

gutefrageAnswerSection: {
    width: '100%',
    flex: 4,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 10, 
},

gutefrageAvatar: {
    width: 70,
    height: 70,
    marginRight: 15,
},

gutefrageAnswerInfo: {
    flex: 1,
    alignSelf: 'stretch',
    minWidth: 0,
},

gutefrageAnswerName: {
    fontSize: 26,
    fontWeight: '900',
},

gutefrageAnswerBox: {
    width: '100%',
    flex: 1,
    marginTop: 5,
    overflow: 'hidden',
},

gutefrageAnswerText: {
    fontWeight: '900',
    color: '#000000',
},

};

// ── GoFundMe ─────────────────────────────────────────
const gofundmeStyles = {
gofundmeInterface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    overflow: 'hidden',
},

gofundmeHeader: {
    width: '100%',
    height: 70,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
},

gofundmeLogoBox: {
    flexDirection: 'row',
    alignItems: 'center',
},

gofundmeLogoGo: {
    fontSize: 26,
    fontWeight: '900',
    color: 'rgba(255,255,255,0.6)',
},

gofundmeLogoFundMe: {
    fontSize: 26,
    fontWeight: '900',
    color: '#FFFFFF',
},

gofundmeTitleSection: {
    width: '100%',
    flex: 2,
    paddingHorizontal: 20,
    paddingTop: 15,
},

gofundmeTitleBox: {
    width: '100%',
    flex: 1,
    overflow: 'hidden',
},

gofundmeTitle: {
    fontWeight: '900',
    color: '#000000',
},

gofundmeStatsRow: {
    width: '100%',
    height: 80,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    borderBottomWidth: 8,
    borderBottomColor: '#E5E5E5',
},

gofundmeStatBlock: {
    marginRight: 15,
},

gofundmeStatValue: {
    fontSize: 24,
    fontWeight: '900',
},

gofundmeStatLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#AAAAAA',
    marginTop: 2,
},

gofundmeButton: {
    marginLeft: 'auto',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
},

gofundmeButtonText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#FFFFFF',
    textAlign: 'center',
},

gofundmeCommentSection: {
    width: '100%',
    flex: 2,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 15,
    paddingBottom: 20,
},

gofundmeAvatar: {
    width: 70,
    height: 70,
    marginRight: 15,
},

gofundmeCommentInfo: {
    flex: 1,
    alignSelf: 'stretch', 
    minWidth: 0,
},

gofundmeName: {
    fontSize: 24,
    fontWeight: '900',
},

gofundmeCommentBox: {
    width: '100%',
    flex: 1,
    marginTop: 0,
    marginBottom: 5,
    overflow: 'hidden',
},

gofundmeCommentText: {
    fontWeight: '900',
    color: '#000000',
},

};

// ── Twitter ──────────────────────────────────────────
const twitterStyles = {
twitterInterface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    overflow: 'hidden',
    },

twitterHeader: {
    width: '100%',
    height: '40%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 10,
    overflow: 'hidden',
},

twitterAvatar: {
    width: 70,
    height: 70,
    marginRight: 15,
},

twitterHeaderInfo: {
    flex: 1,
    alignSelf: 'stretch', 
    minWidth: 0,
},

twitterName: {
    fontSize: 28,
    fontWeight: '900',
},

twitterTextBox: {
    width: '100%',
    flex: 1,
    marginTop: 4,
    overflow: 'hidden',
},

twitterText: {
    fontWeight: '900',
    color: '#000000',
},

twitterHashtagBox: {
    width: '100%',
    height: '45%',
    marginTop: 5,
    paddingHorizontal: 20,
    overflow: 'hidden',
},

twitterHashtag: {
    fontWeight: '900',
    textAlign: 'left',
},

twitterStatsRow: {
    width: '100%',
    height: 70,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 20, 
},

twitterStatBlock: {
    flexDirection: 'row',
    alignItems: 'center',
},

twitterStatText: {
    fontSize: 20,
    fontWeight: '700',
    color: '#AAAAAA',
    marginLeft: 8,
},

};

// ── Ebay ─────────────────────────────────────────────
const ebayStyles = {
ebayInterface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    overflow: 'hidden',
},

ebaySearchBar: {
    width: '100%',
    height: 70,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
},

ebaySearchInput: {
    flex: 1, 
    height: 40,
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    minWidth: 0,
    overflow: 'hidden',
},

ebaySearchPlaceholder: {
    flex: 1,
    fontSize: 16,
    color: '#999999',
    minWidth: 0,
},

ebayTitleSection: {
    width: '100%',
    height: '35%',
    paddingHorizontal: 20,
    paddingTop: 10,
},

ebayTitleBox: {
    width: '100%',
    flex: 1,
    overflow: 'hidden',
},

ebayTitle: {
    fontWeight: '900',
    color: '#000000',
},

ebayActionRow: {
    width: '100%',
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    borderBottomWidth: 8,
    borderBottomColor: '#E5E5E5',
},

ebayStars: {
    flexDirection: 'row',
    alignItems: 'center',
},

ebayCartButton: {
    backgroundColor: '#AAAAAA',
    borderRadius: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
},

ebayCartButtonText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#FFFFFF',
},

ebayCommentSection: {
    width: '100%',
    height: '40%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 15,
    paddingBottom: 10,
},

ebayAvatar: {
    width: 70,
    height: 70,
    marginRight: 15,
},

ebayCommentInfo: {
    flex: 1,
    alignSelf: 'stretch',  
    minWidth: 0,
},

ebayName: {
    fontSize: 26,
    fontWeight: '900',
},

ebayCommentBox: {
    width: '100%',
    flex: 1,
    marginTop: 5,
    overflow: 'hidden',
},

ebayCommentText: {
    fontWeight: '900',
    color: '#000000',
},

ebaySearchButton: {
    alignSelf: 'stretch',
    width: 45,
    justifyContent: 'center',
    alignItems: 'center',
},

};

// ── Facebook ─────────────────────────────────────────
const facebookStyles = {
facebookInterface: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    overflow: 'hidden',
},

facebookImageArea: {
    marginTop: 15,
    marginHorizontal: 15,
},

facebookImage: {
    borderRadius: 16,
},

facebookCaptionSection: {
    width: '100%',
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 15,
    paddingBottom: 10,
},

facebookAvatar: {
    width: 60,
    height: 60,
    marginRight: 15,
},

facebookCaptionInfo: {
    flex: 1,
    alignSelf: 'stretch',
    minWidth: 0,
},

facebookName: {
    fontSize: 26,
    fontWeight: '900',
},

facebookCaptionBox: {
    width: '100%',
    flex: 1,
    marginTop: 5,
    overflow: 'hidden',
},

facebookCaptionText: {
    fontWeight: '900',
    color: '#000000',
},

facebookActionRow: {
    width: '100%',
    height: 55,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    borderTopWidth: 1,
    borderTopColor: '#E5E5E5',
},

facebookLikes: {
    flexDirection: 'row',
    alignItems: 'center',
},

facebookLikeIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
},

facebookLikesText: {
    fontSize: 20,
    fontWeight: '700',
    color: '#555555',
},

facebookActions: {
    flexDirection: 'row',
    alignItems: 'center',
},

};

// ── Zusammenführen ───────────────────────────────────
const styles = StyleSheet.create({
...sharedStyles,
...googleMapsStyles,
...redditStyles,
...youtubeStyles,
...linkedinStyles,
...tagesschauStyles,
...gutefrageStyles,
...gofundmeStyles,
...twitterStyles,
...ebayStyles,
...facebookStyles,
});