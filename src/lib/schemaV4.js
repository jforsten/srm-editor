// Model-memory schema for parameterVersion 0x04 receivers (earlier Smart
// AS3X/SAFE firmware: AR637T, AR630, AR631, AR8360T presets), extracted from
// SpmProgrammer.exe 3.10.x. Blocks are in binary order = rawSectionData
// sections "0".."7".
// One change from the exe text: cpSettings._padding before outputScaler. The
// text omits this C alignment byte; Spektrum's own sectionData includes it,
// and with it the block is exactly the 2484 bytes of the raw section.
export const SCHEMA_V4 = `
servoFailSafeMode: {
    servoFailSafeMode: u8[32],
}
identification: {
    bnfSku: u8[16],
    productName: u8[32],
}
orientation: {
    xSource: u8,
    ySource: u8,
    zSource: u8,
    rfu: u8,
}
cpSettings: {
    modelType: u8,
    processorMode: u8,
    defaultFlightMode: u8,
    rfu1: u8,
    dualRatePos: u8[10][3],
    dualRateNeg: u8[10][3],
    expoPos: i8[10][3],
    expoNeg: i8[10][3],
    surfaceSettings: {
        sourceCh: u8,
        linkedInput: u8,
        rfu: i16,
        travelPos: i16,
        travelNeg: i16,
        subtrim: i16,
        absTravelPos: i16,
        absTravelNeg: i16,
        balanceX: i16[7],
        balanceY: i16[7],
        reverseCh: u8,
        reverseAxis: u8[3],
        axisWeight: u8[3],
        throttleWeight: u8,
        rfu: u8[2],
    }[32],
    outputSource: u8[32],
    flightModeCh: u8,
    gainChannel: u8[3],
    rxModelSurfaceSettings: {
        sourceCh: u8,
        linkedInput: u8,
        rfu: i16,
        travelPos: i16,
        travelNeg: i16,
        subtrim: i16,
        absTravelPos: i16,
        absTravelNeg: i16,
        balanceX: i16[7],
        balanceY: i16[7],
        reverseCh: u8,
        reverseAxis: u8[3],
        axisWeight: u8[3],
        throttleWeight: u8,
        rfu1: u8[2],
    }[4],
    initSetupFlags: u8,
    _padding: u8,
    outputScaler: u16,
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
        rfu: u8[2],
    }[16],
    gainChannelSafe: u8[2],
    maxFlightModes: u8,
    safeModelType: u8,
    safeSelectDefaultFlightMode: u8,
    advancedGainChannel: {
        sourceCh: u8,
        mode: u8,
        axis: u8,
        pid: u8,
    }[6],
    rfu: u8[2],
}
generalStabilitySettings: {
    stabilityEnabled: u8,
    safeEnabled: u8,
    fixedLiveGain: u8[10],
    stabilityFeatures: u8[10],
    bindPlugSafeToggle: u8,
    rfu: u8,
}
as3xSettings: {
    priority: u8[10][3],
    rateGains: {
        kp: u8,
        ki: u8,
        kd: u8,
    }[10][3],
    isRateGainRelative: u8[10][3],
    pidPrescaler: {
        kp: u16,
        ki: u16,
        kd: u16,
    },
    rotationRate: u16,
    isHeadingEnabled: u8[10][3],
    headingRotationLimit: u16[3],
    rfu: u8[2],
}
as6xSettings: {
    attitudeGains: {
        kp: u8,
        ki: u8,
        kd: u8,
    }[10][3],
    isAttitudeGainRelative: u8[10][3],
    pidPrescaler: {
        kp: u16,
        ki: u16,
        kd: u16,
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
    attitudeTrim: i8[2],
    failsafeAngles: i8[2],
    failsafeSafeEnabled: u8,
    panicSource: u8,
    panicDelay: u8,
    panicEnvelopeRightUp: u8[2],
    panicEnvelopeLeftDown: u8[2],
    yawPanicFailsafeCompensation: i8,
    panicFlightMode: u8,
    priority: u8[10][3],
    attitudeSpeed: u8[10][3],
}
servoFramerate: {
    servoFramerate: u8[32],
}
`
