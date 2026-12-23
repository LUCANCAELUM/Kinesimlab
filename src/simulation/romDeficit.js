/**
 * Clinical Range-of-Motion (ROM) Deficit & Impingement Zone Evaluation Engine.
 * Uses normative active joint ROM ceilings and anatomical painful-arc / compression bands.
 */
export const JOINT_ROM_SPECS = {
  shoulderR: {
    label: 'R Shoulder Flex',
    shortLabel: 'Shoulder R',
    minNorm: -25,
    maxNorm: 165,
    painfulArc: [70, 120],
    impingeHigh: 145,
    noteHigh: 'Subacromial / superior labral compression',
    noteArc: 'Painful arc (supraspinatus tendon impingement)',
    muscles: ['Deltoids', 'Pectoralis Major', 'Trapezius']
  },
  shoulderL: {
    label: 'L Shoulder Flex',
    shortLabel: 'Shoulder L',
    minNorm: -25,
    maxNorm: 165,
    painfulArc: [70, 120],
    impingeHigh: 145,
    noteHigh: 'Subacromial / superior labral compression',
    noteArc: 'Painful arc (supraspinatus tendon impingement)',
    muscles: ['Deltoids', 'Pectoralis Major', 'Trapezius']
  },
  elbowR: {
    label: 'R Elbow Flex',
    shortLabel: 'Elbow R',
    minNorm: 0,
    maxNorm: 145,
    impingeHigh: 128,
    noteHigh: 'Anterior coronoid / biceps tendon pinch',
    noteArc: '',
    muscles: ['Biceps Brachii', 'Triceps Brachii', 'Forearm Flexors']
  },
  elbowL: {
    label: 'L Elbow Flex',
    shortLabel: 'Elbow L',
    minNorm: 0,
    maxNorm: 145,
    impingeHigh: 128,
    noteHigh: 'Anterior coronoid / biceps tendon pinch',
    noteArc: '',
    muscles: ['Biceps Brachii', 'Triceps Brachii', 'Forearm Flexors']
  },
  hipR: {
    label: 'R Hip Flex',
    shortLabel: 'Hip R',
    minNorm: -20,
    maxNorm: 115,
    impingeHigh: 90,
    noteHigh: 'Anterior FAI (femoroacetabular impingement)',
    noteArc: '',
    muscles: ['Gluteus Maximus', 'Gluteus Medius', 'Hamstrings', 'Quadriceps']
  },
  hipL: {
    label: 'L Hip Flex',
    shortLabel: 'Hip L',
    minNorm: -20,
    maxNorm: 115,
    impingeHigh: 90,
    noteHigh: 'Anterior FAI (femoroacetabular impingement)',
    noteArc: '',
    muscles: ['Gluteus Maximus', 'Gluteus Medius', 'Hamstrings', 'Quadriceps']
  },
  kneeR: {
    label: 'R Knee Flex',
    shortLabel: 'Knee R',
    minNorm: 0,
    maxNorm: 135,
    impingeHigh: 102,
    noteHigh: 'Peak patellofemoral & meniscal compression',
    noteArc: '',
    muscles: ['Quadriceps', 'Hamstrings', 'Gastrocnemius', 'Tibialis Anterior']
  },
  kneeL: {
    label: 'L Knee Flex',
    shortLabel: 'Knee L',
    minNorm: 0,
    maxNorm: 135,
    impingeHigh: 102,
    noteHigh: 'Peak patellofemoral & meniscal compression',
    noteArc: '',
    muscles: ['Quadriceps', 'Hamstrings', 'Gastrocnemius', 'Tibialis Anterior']
  },
  spine: {
    label: 'Lumbar Flex',
    shortLabel: 'Lumbar',
    minNorm: -15,
    maxNorm: 50,
    impingeHigh: 34,
    noteHigh: 'Posterior annulus disc shear / facet load',
    noteArc: '',
    muscles: ['Erector Spinae', 'Rectus Abdominis', 'External Obliques', 'Latissimus Dorsi']
  }
};

/**
 * Evaluates live ROM deficit [0..1] per joint and maps impingement severity to muscles.
 * @param {Record<string, number>} joints - Current rig joint angles in degrees
 * @param {number} restrictionPct - Simulated clinical stiffness restriction [0..0.45]
 */
export function evaluateRomDeficit(joints = {}, restrictionPct = 0) {
  const rFactor = Math.max(0.55, 1.0 - Math.max(0, Math.min(0.45, restrictionPct)));
  const jointScores = {};
  const muscleScores = {};
  let worstJoint = null;

  Object.entries(JOINT_ROM_SPECS).forEach(([key, spec]) => {
    const rawAngle = Number(joints[key] || 0);
    const effectiveMax = spec.maxNorm * rFactor;
    const effectiveMin = spec.minNorm * rFactor;

    let deficit = 0;
    let clinicalNote = 'Within healthy functional ROM';

    // End-range compression approaching or exceeding effective restricted ceiling
    const highThreshold = Math.min(spec.impingeHigh * rFactor, effectiveMax * 0.80);
    if (rawAngle > highThreshold) {
      const span = Math.max(10, effectiveMax - highThreshold);
      deficit = Math.max(deficit, Math.min(1, 0.35 + ((rawAngle - highThreshold) / span) * 0.65));
      clinicalNote = spec.noteHigh;
    }

    // Extension deficit / hyperextension check
    if (rawAngle < effectiveMin + 4 && spec.minNorm < 0) {
      const over = Math.abs(rawAngle - (effectiveMin + 4));
      deficit = Math.max(deficit, Math.min(1, 0.38 + over * 0.04));
      clinicalNote = 'End-range extension / capsular tension';
    }

    // Shoulder painful arc (subacromial impingement band)
    if (spec.painfulArc) {
      const [lo, hi] = spec.painfulArc;
      const arcMid = (lo + hi) * 0.5;
      const abdBonus = key === 'shoulderR' ? Math.max(0, (joints.shoulderAbdR || 0) - 55) / 85 : Math.max(0, (joints.shoulderAbdL || 0) - 55) / 85;
      if (rawAngle >= lo && rawAngle <= hi) {
        const dist = Math.abs(rawAngle - arcMid) / ((hi - lo) * 0.5);
        const arcScore = 0.45 + (1 - dist) * 0.42 + restrictionPct * 0.45;
        if (arcScore > deficit) {
          deficit = Math.min(1, arcScore);
          clinicalNote = spec.noteArc;
        }
      }
      if (abdBonus > 0.1) {
        const abdScore = Math.min(1, 0.4 + abdBonus * 0.55 + restrictionPct * 0.35);
        if (abdScore > deficit) {
          deficit = abdScore;
          clinicalNote = 'Lateral abduction painful arc';
        }
      }
    }

    // Add mild baseline offset when clinical restriction is actively simulated
    if (restrictionPct > 0.02 && rawAngle > 20) {
      deficit = Math.min(1, Math.max(deficit, restrictionPct * 0.65 * Math.min(1, rawAngle / effectiveMax)));
    }

    const status = deficit >= 0.66 ? 'IMPINGEMENT' : (deficit >= 0.34 ? 'CAUTION' : 'NORMAL');
    const info = {
      key,
      label: spec.label,
      shortLabel: spec.shortLabel,
      angleDeg: Math.round(rawAngle),
      limitDeg: Math.round(effectiveMax),
      deficit,
      status,
      note: clinicalNote
    };
    jointScores[key] = info;

    if (!worstJoint || deficit > worstJoint.deficit) {
      worstJoint = info;
    }

    spec.muscles.forEach((mName) => {
      muscleScores[mName] = Math.max(muscleScores[mName] || 0, deficit);
    });
  });

  // Also ensure Sternocleidomastoid & Serratus Anterior reflect shoulder/spine compensation
  muscleScores['Serratus Anterior'] = Math.max(muscleScores['Serratus Anterior'] || 0, (jointScores.shoulderR?.deficit || 0) * 0.8);
  muscleScores['Sternocleidomastoid'] = Math.max(muscleScores['Sternocleidomastoid'] || 0, (jointScores.spine?.deficit || 0) * 0.55);

  return {
    jointScores,
    muscleScores,
    worstJoint: worstJoint || { shortLabel: 'None', deficit: 0, status: 'NORMAL', note: 'All joints clear' }
  };
}
