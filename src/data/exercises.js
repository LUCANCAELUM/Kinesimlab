export const FALLBACK_EXERCISES = [
  {
    id: 'bicep_curl',
    name: 'Dumbbell Bicep Curl',
    category: 'Isolation',
    equipment: 'Dumbbell',
    propMode: 'dumbbell',
    primaryMuscle: 'Biceps Brachii',
    secondaryMuscles: ['Forearm Flexors', 'Deltoids'],
    antagonists: ['Triceps Brachii'],
    emgWeights: { 'Biceps Brachii': 1.0, 'Forearm Flexors': 0.58, 'Deltoids': 0.28, 'Triceps Brachii': 0.16, 'Rectus Abdominis': 0.14 },
    difficulty: 'Beginner',
    pennationDeg: 12,
    lengthM: 0.28,
    thicknessM: 0.034,
    momentArmM: 0.31,
    romRad: 2.1,
    bodyweightRatio: 0,
    dynamicGrf: 0.06,
    cues: ['Pin elbows softly to ribcage', 'Supinate wrists through peak flexion', 'Control 3s eccentric lowering'],
    defaultJoints: { shoulderR: 10, elbowR: 110, shoulderL: 10, elbowL: 15, hipR: 0, kneeR: 4, hipL: 0, kneeL: 4, spine: 0 },
    evaluate: (p) => {
      const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
      return { elbowR: 18 + s * 114, elbowL: 18 + s * 114, shoulderR: 6 + s * 14, shoulderL: 6 + s * 14, hipR: 2, hipL: 2, kneeR: 4, kneeL: 4, spine: s * 3 };
    },
    description: 'Isolated elbow flexion driving concentric shortening of both biceps heads against controlled eccentric lowering.'
  },
  {
    id: 'squat',
    name: 'Barbell Back Squat',
    category: 'Compound',
    equipment: 'Barbell',
    propMode: 'barbell_back',
    primaryMuscle: 'Quadriceps',
    secondaryMuscles: ['Gluteus Maximus', 'Hamstrings', 'Erector Spinae', 'Rectus Abdominis'],
    antagonists: ['Tibialis Anterior'],
    emgWeights: { 'Quadriceps': 1.0, 'Gluteus Maximus': 0.88, 'Hamstrings': 0.54, 'Erector Spinae': 0.68, 'Rectus Abdominis': 0.52, 'Gastrocnemius': 0.36, 'Gluteus Medius': 0.44 },
    difficulty: 'Intermediate',
    pennationDeg: 18,
    lengthM: 0.42,
    thicknessM: 0.056,
    momentArmM: 0.38,
    romRad: 1.95,
    bodyweightRatio: 0.82,
    dynamicGrf: 0.32,
    cues: ['Brace 360° intra-abdominal pressure', 'Track knees over second toes', 'Maintain neutral lumbar spine'],
    defaultJoints: { shoulderR: 45, elbowR: 85, shoulderL: 45, elbowL: 85, hipR: 75, kneeR: 98, hipL: 75, kneeL: 98, spine: 22 },
    evaluate: (p) => {
      const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
      return {
        hipR: s * 86, hipL: s * 86,
        kneeR: s * 108, kneeL: s * 108,
        spine: s * 24,
        shoulderR: 38 + s * 12, shoulderL: 38 + s * 12,
        shoulderAbdR: 26, shoulderAbdL: 26,
        elbowR: 92, elbowL: 92
      };
    },
    description: 'High-load lower-extremity compound movement distributing compressive forces across quads, glutes, and spinal stabilizers.'
  },
  {
    id: 'shoulder_press',
    name: 'Overhead Shoulder Press',
    category: 'Compound',
    equipment: 'Dumbbell',
    propMode: 'dumbbell',
    primaryMuscle: 'Deltoids',
    secondaryMuscles: ['Triceps Brachii', 'Trapezius', 'Serratus Anterior'],
    antagonists: ['Latissimus Dorsi'],
    emgWeights: { 'Deltoids': 1.0, 'Triceps Brachii': 0.78, 'Trapezius': 0.62, 'Serratus Anterior': 0.56, 'Rectus Abdominis': 0.35, 'Latissimus Dorsi': 0.18 },
    difficulty: 'Intermediate',
    pennationDeg: 16,
    lengthM: 0.22,
    thicknessM: 0.036,
    momentArmM: 0.26,
    romRad: 1.85,
    bodyweightRatio: 0,
    dynamicGrf: 0.12,
    cues: ['Stack wrists over elbows at bottom', 'Avoid excessive lumbar hyperextension', 'Lock out biceps beside ears'],
    defaultJoints: { shoulderR: 145, elbowR: 25, shoulderL: 145, elbowL: 25, hipR: 0, kneeR: 3, hipL: 0, kneeL: 3, spine: -4 },
    evaluate: (p) => {
      const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
      return {
        shoulderR: 78 + s * 90, shoulderL: 78 + s * 90,
        shoulderAbdR: 18 - s * 10, shoulderAbdL: 18 - s * 10,
        elbowR: 92 - s * 78, elbowL: 92 - s * 78,
        spine: -s * 5, hipR: 0, hipL: 0, kneeR: 4, kneeL: 4
      };
    },
    description: 'Vertical pressing pattern driving anterior/lateral deltoids, triceps brachii, and upward scapular rotators.'
  },
  {
    id: 'bench_press',
    name: 'Standing / Flat Chest Press',
    category: 'Compound',
    equipment: 'Barbell',
    propMode: 'barbell_hands',
    primaryMuscle: 'Pectoralis Major',
    secondaryMuscles: ['Deltoids', 'Triceps Brachii', 'Serratus Anterior'],
    antagonists: ['Latissimus Dorsi', 'Trapezius'],
    emgWeights: { 'Pectoralis Major': 1.0, 'Deltoids': 0.72, 'Triceps Brachii': 0.74, 'Serratus Anterior': 0.45, 'Latissimus Dorsi': 0.2 },
    difficulty: 'Intermediate',
    pennationDeg: 14,
    lengthM: 0.24,
    thicknessM: 0.031,
    momentArmM: 0.29,
    romRad: 1.7,
    bodyweightRatio: 0,
    dynamicGrf: 0.08,
    cues: ['Retract and depress scapulae', 'Keep forearms stacked under bar path', 'Press evenly through midfoot'],
    defaultJoints: { shoulderR: 85, elbowR: 60, shoulderL: 85, elbowL: 60, hipR: 0, kneeR: 0, hipL: 0, kneeL: 0, spine: -4 },
    evaluate: (p) => {
      const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
      return {
        shoulderR: 52 + s * 46, shoulderL: 52 + s * 46,
        shoulderAbdR: 18 - s * 10, shoulderAbdL: 18 - s * 10,
        elbowR: 92 - s * 76, elbowL: 92 - s * 76,
        hipR: 4, hipL: 4, kneeR: 6, kneeL: 6, spine: -3
      };
    },
    description: 'Horizontal pressing pattern targeting sternal and clavicular pectoral fibers alongside triceps extension.'
  },
  {
    id: 'deadlift',
    name: 'Romanian Deadlift (RDL)',
    category: 'Hinge',
    equipment: 'Barbell',
    propMode: 'barbell_hands',
    primaryMuscle: 'Hamstrings',
    secondaryMuscles: ['Gluteus Maximus', 'Erector Spinae', 'Latissimus Dorsi', 'Forearm Flexors'],
    antagonists: ['Quadriceps'],
    emgWeights: { 'Hamstrings': 1.0, 'Gluteus Maximus': 0.92, 'Erector Spinae': 0.85, 'Latissimus Dorsi': 0.52, 'Forearm Flexors': 0.65, 'Quadriceps': 0.22 },
    difficulty: 'Intermediate',
    pennationDeg: 15,
    lengthM: 0.39,
    thicknessM: 0.041,
    momentArmM: 0.42,
    romRad: 1.45,
    bodyweightRatio: 0.48,
    dynamicGrf: 0.26,
    cues: ['Drive hips straight backward', 'Keep bar dragging close along shins', 'Stop when pelvis finishes hinging'],
    defaultJoints: { shoulderR: 25, elbowR: 8, shoulderL: 25, elbowL: 8, hipR: 62, kneeR: 22, hipL: 62, kneeL: 22, spine: 32 },
    evaluate: (p) => {
      const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
      return {
        hipR: s * 68, hipL: s * 68,
        kneeR: 6 + s * 20, kneeL: 6 + s * 20,
        spine: s * 36,
        shoulderR: s * 34, shoulderL: s * 34,
        elbowR: 8, elbowL: 8
      };
    },
    description: 'Posterior-chain hip hinge generating peak eccentric tension across the biceps femoris, semitendinosus, and glutes.'
  },
  {
    id: 'barbell_row',
    name: 'Bent-Over Barbell Row',
    category: 'Compound',
    equipment: 'Barbell',
    propMode: 'barbell_hands',
    primaryMuscle: 'Latissimus Dorsi',
    secondaryMuscles: ['Trapezius', 'Biceps Brachii', 'Erector Spinae', 'Deltoids'],
    antagonists: ['Pectoralis Major'],
    emgWeights: { 'Latissimus Dorsi': 1.0, 'Trapezius': 0.84, 'Biceps Brachii': 0.66, 'Erector Spinae': 0.72, 'Forearm Flexors': 0.55, 'Pectoralis Major': 0.14 },
    difficulty: 'Intermediate',
    pennationDeg: 14,
    lengthM: 0.34,
    thicknessM: 0.038,
    momentArmM: 0.34,
    romRad: 1.55,
    bodyweightRatio: 0.32,
    dynamicGrf: 0.15,
    cues: ['Hinge torso ~40° with rigid core', 'Pull elbows toward iliac crest', 'Pause 1s at peak scapular retraction'],
    defaultJoints: { shoulderR: 48, elbowR: 25, shoulderL: 48, elbowL: 25, hipR: 42, kneeR: 22, hipL: 42, kneeL: 22, spine: 34 },
    evaluate: (p) => {
      const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
      return {
        hipR: 42, hipL: 42, kneeR: 24, kneeL: 24, spine: 32,
        shoulderR: 48 - s * 42, shoulderL: 48 - s * 42,
        elbowR: 16 + s * 86, elbowL: 16 + s * 86
      };
    },
    description: 'Horizontal pulling compound exercise maximizing latissimus dorsi, mid-trapezius, and posterior shoulder recruitment.'
  },
  {
    id: 'lateral_raise',
    name: 'Dumbbell Lateral Raise',
    category: 'Isolation',
    equipment: 'Dumbbell',
    propMode: 'dumbbell',
    primaryMuscle: 'Deltoids',
    secondaryMuscles: ['Trapezius', 'Serratus Anterior'],
    antagonists: ['Latissimus Dorsi'],
    emgWeights: { 'Deltoids': 1.0, 'Trapezius': 0.58, 'Serratus Anterior': 0.42, 'Forearm Flexors': 0.36, 'Latissimus Dorsi': 0.15 },
    difficulty: 'Beginner',
    pennationDeg: 17,
    lengthM: 0.19,
    thicknessM: 0.032,
    momentArmM: 0.52,
    romRad: 1.5,
    bodyweightRatio: 0,
    dynamicGrf: 0.05,
    cues: ['Raise slightly forward in scapular plane', 'Lead with elbows, soft wrist line', 'Avoid shrugging upper traps'],
    defaultJoints: { shoulderR: 8, shoulderAbdR: 65, shoulderL: 8, shoulderAbdL: 65, elbowR: 18, elbowL: 18, hipR: 0, kneeR: 4, hipL: 0, kneeL: 4, spine: 0 },
    evaluate: (p) => {
      const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
      return {
        shoulderR: 8 + s * 10, shoulderL: 8 + s * 10,
        shoulderAbdR: 6 + s * 82, shoulderAbdL: 6 + s * 82,
        elbowR: 18, elbowL: 18, hipR: 0, hipL: 0, kneeR: 4, kneeL: 4, spine: 0
      };
    },
    description: 'Long-lever shoulder abduction isolating the lateral deltoid fascicles across a steep torque curve.'
  },
  {
    id: 'calf_raise',
    name: 'Standing Calf Raise',
    category: 'Isolation',
    equipment: 'Bodyweight',
    propMode: 'none',
    primaryMuscle: 'Gastrocnemius',
    secondaryMuscles: ['Tibialis Anterior', 'Quadriceps'],
    antagonists: ['Tibialis Anterior'],
    emgWeights: { 'Gastrocnemius': 1.0, 'Tibialis Anterior': 0.24, 'Quadriceps': 0.28, 'Gluteus Maximus': 0.22 },
    difficulty: 'Beginner',
    pennationDeg: 24,
    lengthM: 0.25,
    thicknessM: 0.038,
    momentArmM: 0.16,
    romRad: 0.85,
    bodyweightRatio: 1.0,
    dynamicGrf: 0.38,
    cues: ['Rise straight through big toe joint', 'Hold 1s isometric peak', 'Lower into deep Achilles stretch'],
    defaultJoints: { shoulderR: 8, elbowR: 12, shoulderL: 8, elbowL: 12, hipR: 0, kneeR: 0, hipL: 0, kneeL: 0, spine: 0 },
    evaluate: (p) => {
      const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
      return { kneeR: s * 4, kneeL: s * 4, ankleLift: s * 0.068, shoulderR: 6, shoulderL: 6, elbowR: 12, elbowL: 12 };
    },
    description: 'High-pennation ankle plantarflexion loading the gastrocnemius heads and Achilles tendon elastic recoil.'
  },
  {
    id: 'lunge',
    name: 'Alternating Forward Lunge',
    category: 'Unilateral',
    equipment: 'Dumbbell',
    propMode: 'dumbbell',
    primaryMuscle: 'Gluteus Maximus',
    secondaryMuscles: ['Quadriceps', 'Hamstrings', 'Gluteus Medius', 'Gastrocnemius'],
    antagonists: ['Tibialis Anterior'],
    emgWeights: { 'Gluteus Maximus': 1.0, 'Quadriceps': 0.88, 'Hamstrings': 0.62, 'Gluteus Medius': 0.72, 'Gastrocnemius': 0.45, 'Rectus Abdominis': 0.38 },
    difficulty: 'Beginner',
    pennationDeg: 17,
    lengthM: 0.34,
    thicknessM: 0.052,
    momentArmM: 0.35,
    romRad: 1.6,
    bodyweightRatio: 0.74,
    dynamicGrf: 0.28,
    cues: ['Keep front knee aligned with toes', 'Stabilize pelvis against frontal drop', 'Drive back through heel'],
    defaultJoints: { shoulderR: 15, elbowR: 45, shoulderL: 15, elbowL: 45, hipR: 72, kneeR: 85, hipL: -18, kneeL: 78, spine: 8 },
    evaluate: (p) => {
      const s = Math.sin(p * Math.PI * 2);
      const r = Math.max(0, s);
      const l = Math.max(0, -s);
      return {
        hipR: r * 72 - l * 22, kneeR: r * 88 + l * 68,
        hipL: l * 72 - r * 22, kneeL: l * 88 + r * 68,
        shoulderR: l * 24, shoulderL: r * 24,
        elbowR: 18, elbowL: 18, spine: (r + l) * 6
      };
    },
    description: 'Asymmetric unilateral stride challenging hip extensors, frontal-plane gluteus medius stabilization, and balance.'
  },
  {
    id: 'tricep_ext',
    name: 'Overhead Tricep Extension',
    category: 'Isolation',
    equipment: 'Dumbbell',
    propMode: 'dumbbell',
    primaryMuscle: 'Triceps Brachii',
    secondaryMuscles: ['Deltoids', 'Rectus Abdominis'],
    antagonists: ['Biceps Brachii'],
    emgWeights: { 'Triceps Brachii': 1.0, 'Deltoids': 0.38, 'Rectus Abdominis': 0.35, 'Biceps Brachii': 0.16 },
    difficulty: 'Beginner',
    pennationDeg: 13,
    lengthM: 0.27,
    thicknessM: 0.032,
    momentArmM: 0.27,
    romRad: 1.9,
    bodyweightRatio: 0,
    dynamicGrf: 0.05,
    cues: ['Keep upper arms vertical near temples', 'Fully lengthen long head at bottom', 'Extend without flaring elbows'],
    defaultJoints: { shoulderR: 162, elbowR: 65, shoulderL: 162, elbowL: 65, hipR: 0, kneeR: 4, hipL: 0, kneeL: 4, spine: 0 },
    evaluate: (p) => {
      const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
      return { shoulderR: 162, shoulderL: 162, shoulderAbdR: 8, shoulderAbdL: 8, elbowR: 112 - s * 96, elbowL: 112 - s * 96, spine: 0 };
    },
    description: 'Places the biarticular long head of the triceps brachii under deep stretch before concentric elbow extension.'
  },
  {
    id: 'good_morning',
    name: 'Barbell Good Morning',
    category: 'Hinge',
    equipment: 'Barbell',
    propMode: 'barbell_back',
    primaryMuscle: 'Erector Spinae',
    secondaryMuscles: ['Hamstrings', 'Gluteus Maximus', 'Rectus Abdominis'],
    antagonists: ['Rectus Abdominis'],
    emgWeights: { 'Erector Spinae': 1.0, 'Hamstrings': 0.88, 'Gluteus Maximus': 0.82, 'Rectus Abdominis': 0.42 },
    difficulty: 'Advanced',
    pennationDeg: 11,
    lengthM: 0.36,
    thicknessM: 0.034,
    momentArmM: 0.46,
    romRad: 1.25,
    bodyweightRatio: 0.42,
    dynamicGrf: 0.16,
    cues: ['Maintain soft 15° knee bend', 'Keep spine rigid without rounding', 'Drive hips forward to finish'],
    defaultJoints: { shoulderR: 42, elbowR: 88, shoulderL: 42, elbowL: 88, hipR: 52, kneeR: 14, hipL: 52, kneeL: 14, spine: 28 },
    evaluate: (p) => {
      const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
      return {
        hipR: s * 58, hipL: s * 58,
        kneeR: 10 + s * 8, kneeL: 10 + s * 8,
        spine: s * 32,
        shoulderR: 42, shoulderL: 42,
        shoulderAbdR: 28, shoulderAbdL: 28,
        elbowR: 92, elbowL: 92
      };
    },
    description: 'Long-lever posterior chain hinge imposing high isometric demand across erector spinae and proximal hamstrings.'
  },
  {
    id: 'core_knee_raise',
    name: 'Alternating High Knee Drive',
    category: 'Core',
    equipment: 'Bodyweight',
    propMode: 'none',
    primaryMuscle: 'Rectus Abdominis',
    secondaryMuscles: ['External Obliques', 'Quadriceps', 'Sternocleidomastoid'],
    antagonists: ['Erector Spinae'],
    emgWeights: { 'Rectus Abdominis': 1.0, 'External Obliques': 0.82, 'Quadriceps': 0.65, 'Gluteus Medius': 0.52, 'Erector Spinae': 0.25 },
    difficulty: 'Beginner',
    pennationDeg: 8,
    lengthM: 0.31,
    thicknessM: 0.024,
    momentArmM: 0.25,
    romRad: 1.65,
    bodyweightRatio: 0.28,
    dynamicGrf: 0.24,
    cues: ['Posteriorly tilt pelvis on lift', 'Keep standing leg strong & tall', 'Exhale forcefully at top knee drive'],
    defaultJoints: { shoulderR: 15, elbowR: 60, shoulderL: 15, elbowL: 60, hipR: 88, kneeR: 96, hipL: 0, kneeL: 4, spine: 6 },
    evaluate: (p) => {
      const s = Math.sin(p * Math.PI * 2);
      const r = Math.max(0, s);
      const l = Math.max(0, -s);
      return {
        hipR: r * 92, kneeR: r * 98 + 4,
        hipL: l * 92, kneeL: l * 98 + 4,
        shoulderR: l * 40, shoulderL: r * 40,
        elbowR: 72, elbowL: 72,
        spine: (r + l) * 8
      };
    },
    description: 'Dynamic trunk-flexion & hip-flexor drive activating rectus abdominis, obliques, and contralateral stance stabilizers.'
  }
];

export async function loadExercises() {
  try {
    const res = await fetch('/api/movekit/exercises');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.exercises) && data.exercises.length > 0) {
        return {
          source: `MoveKit Live (${data.count} indexed)`,
          items: FALLBACK_EXERCISES,
          remoteCatalog: data.exercises
        };
      }
    }
  } catch {
    // Graceful offline fallback
  }
  return {
    source: 'Curated 3D Profiles (12)',
    items: FALLBACK_EXERCISES,
    remoteCatalog: []
  };
}
