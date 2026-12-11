// Model-memory schema for parameterVersion 0x05 receivers (AR637T/AR637TA
// family, deviceProductCode 0x83), extracted from SpmProgrammer.exe 3.10.x.
// Blocks are listed in binary order, which is also the order of the
// rawSectionData sections "0".."12" in an .srm file.
export const SCHEMA_V5 = `
servoFailSafeMode: {
    servoFailSafeMode: u8[32],
}
txConfig: {
    rfu: u8[1000],
}
receiverSettings: {
    orientation: {
        xSource: u8,
        ySource: u8,
        zSource: u8,
        rfu1: u8,
    },
    optionBits: u8,
    rfu2: u8,
    attitudeTrim: i8[2],
    gyroPassbandHz: u32,
    gyroStopbandHz: u32,
}
cpSettings: {
    modelType: u8,
    processorMode: u8,
    defaultFlightMode: u8,
    initSetupFlags: u8,
    dualRatePos: u8[10][3],
    dualRateNeg: u8[10][3],
    expoPos: i8[10][3],
    expoNeg: i8[10][3],
    surfaceSettings: {
        sourceCh: u8,
        linkedInput: u8,
        subtrim: i16,
        travelPos: i16,
        travelNeg: i16,
        absTravelPos: i16,
        absTravelNeg: i16,
        balanceX: i16[7],
        balanceY: i16[7],
        reverseCh: u8,
        reverseAxis: u8[3],
        throttleWeight: u8,
        axisWeight: u8[3],
        fcInstance: u8,
        setupSource: u8,
        rfu: u8[6],
    }[32],
    flightModeCh: u8[5],
    maxFlightModes: u8,
    rfu1: u8[2],
    rxModelSurfaceSettings: {
        sourceCh: u8,
        linkedInput: u8,
        subtrim: i16,
        travelPos: i16,
        travelNeg: i16,
        absTravelPos: i16,
        absTravelNeg: i16,
        balanceX: i16[7],
        balanceY: i16[7],
        reverseCh: u8,
        reverseAxis: u8[3],
        throttleWeight: u8,
        axisWeight: u8[3],
        fcInstance: u8,
        setupSource: u8,
        rfu: u8[6],
    }[4],
    mixes: {
        mixType: u8,
        mixMaster: u8,
        mixSlave: u8,
        mixPosRate: i8,
        mixNegRate: i8,
        offset: i8,
        points: {
            x: i8,
            y: i8,
        }[5],
        includeMasterTrim: u8,
        mixRateChannel: u8,
        conditionID: u8,
        activePositions: u8,
        onlyWhenSafe: u8,
        safeCondition: u8,
        mixSpeed: u8,
        mixOptions: u8,
        rfu: u8[8],
    }[8],
    safeModelType: u8,
    safeSelectDefaultFlightMode: u8,
    outputScaler: u16,
    advancedGainChannel: {
        sourceCh: u8,
        mode: u8,
        axis: u8,
        liveGainSetting: u8,
        fcInstance: u8,
        rfu: u8,
    }[10],
}
generalStabilitySettings: {
    as3xFeatureFlags: u32,
    as6xFeatureFlags: u32,
    stabilityFeatures: u32[5][10],
    stabilityEnabled: u8,
    safeEnabled: u8,
    bindPlugSafeToggle: u8,
    rfu: u8,
}
as3xSettings: {
    priority: u8[10][3],
    rotationRate: u16,
    rateGains: {
        kp: u8,
        ki: u8,
        kd: u8,
        rfu: u8,
    }[10][3],
    isRateGainAdjustable: u32[10][3],
    pidPrescaler: {
        kp: u16,
        ki: u16,
        kd: u16,
        rfu: u16,
    },
    priorityBleedIn: u8[10][3],
    priorityBleedOut: u8[10][3],
}
as6xSettings: {
    attitudeGains: {
        kp: u8,
        ki: u8,
        kd: u8,
        rfu: u8,
    }[10][3],
    isAttitudeGainAdjustable: u32[10][3],
    pidPrescaler: {
        kp: u16,
        ki: u16,
        kd: u16,
        rfu: u16,
    },
    envelopeRightUp: u8[10][2],
    envelopeLeftDown: u8[10][2],
    lowThrottleToPitch: {
        threshold: u8,
        angle: i8,
    },
    highThrottleToPitch: {
        threshold: u8,
        angle: i8,
    },
    priority: u8[10][3],
    attitudeSpeed: u8[10][3],
}
servoFramerate: {
    servoFramerate: u8[32],
}
nosewheelSettings: {
    nosewheelChannel: u8,
    gainChannel: u8,
    gearChannel: u8,
    gearReverse: u8,
    travelPos: i16,
    travelNeg: i16,
    gain: {
        kp: u8,
        ki: u8,
        kd: u8,
        rfu: u8,
    },
    pidPrescaler: {
        kp: u16,
        ki: u16,
        kd: u16,
        rfu: u16,
    },
    activationDelay: u8,
    headingWindow: u8,
    stabilizationReverse: u8,
    priority: u8,
}
safeFailsafeSettings: {
    failsafeAngles: i8[2],
    failsafeSafeEnabled: u8,
    rfu: u8,
}
panicSettings: {
    panicSource: u8,
    panicDelay: u8,
    panicEnvelopeRightUp: u8[2],
    panicEnvelopeLeftDown: u8[2],
    yawPanicFailsafeCompensation: i8,
    panicFlightMode: u8,
}
handLaunchAssistSettings: {
    gForceThreshold: u16,
    triggerWindow: u16,
    handLaunchAssistFlightMode: u8,
    throttleThreshold: u8,
    duration: u8,
    pitchAngle: u8,
}
portMapping: {
    portMapping: u8[32],
}
`
