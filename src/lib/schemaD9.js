// Model-memory layout for the AR636-family single-blob .srm format
// ("rawData" with one 1856-byte image; deviceProductCode 0xD9 AR636 and
// 0xDB AR9350). Spektrum Programmer decodes this format in code, not from an
// embedded schema, so this layout was reconstructed:
//   - member order follows the order of the field-name strings in
//     SpmProgrammer.exe (they are emitted in serialization order);
//   - offsets and types were fitted against the decoded "data" block that
//     seven of Spektrum's AS3X/SAFE preset files carry: all 6713 decoded
//     values match.
// Not located: mixes[].mixMaster.trimEnabled (a flag inside the mixMaster
// byte; always 0 in the samples) and autopilot.geoRadius (an older
// Programmer's 16-bit view of the thrustLimit/pitchOffset bytes).
export const SCHEMA_D9 = `
root: {
    legacy: {
        rateGain: u8[3][3],
        headingGain: u8[3][3],
        rfu: u8[46],
    },
    system: {
        channel2slot: u8[20],
        axis2aircraft: u8,
        axisDirection: u8,
        flightModeSwitch: u8,
        gyroThresholdEnable: u8,
        sensorDigitalFilter: u8,
        safeLimitedFlightModesDisabled: u8,
        safeLimitedFlightModeSwitch: u8,
        defaultSafeLimitedFlightMode: i8,
        defaultFlightMode: i8,
        rfu: u8[35],
    },
    axis: {
        stickGain: i8[5],
        dualRatePos: u8[5],
        dualRateNeg: u8[5],
        expoPos: i8[5],
        expoNeg: i8[5],
        headingHoldDelay: u8[5],
        rfu: u8[50],
    }[3],
    surface: {
        associatedMix: u8,
        associatedAxis: u8,
        posTravel: u8,
        negTravel: u8,
        subTrimH: u8,
        subTrimL: u8,
        balance_X: i8[7],
        balance_Y: i8[7],
        absTravelPos: u16,
        absTravelNeg: u16,
        rfu: u8[8],
    }[20],
    mixes: {
        mixMaster: {
            mixMaster: u8,
        },
        mixSlave: u8,
        mixPosRate: i8,
        mixNegRate: i8,
        conditionID: u8,
        activePositions: u8,
        offset: i8,
        mixRateChannel: u8,
        points: {
            x: i8,
            y: i8,
        }[3],
        rfu: u8[2],
    }[16],
    servo: {
        outputSurface2servo: u8[20],
        failsafe: u8[3],
        frameRate: u8[5],
        phase: u8[5],
        rfu: u8[15],
    },
    differential: {
        innerRollDifferential: i8[5],
        outerRollDifferential: i8[5],
        yawDifferential: i8[5],
        rfu: u8[17],
    },
    autopilot: {
        attitude: {
            envelopePos: u8,
            envelopeNeg: u8,
            feature: u8,
        }[5][2],
        thr2pitch: {
            threshold: u8,
            angle: i8,
        }[2],
        panic: {
            source: u8,
            envelope: {
                pos: u8,
                neg: u8,
            }[2],
        },
        compensation: u8,
        pidStability: {
            kp: u8,
            ki: u8,
            kd: u8,
        }[3][3],
        pidAttitude: {
            kp: u8,
            ki: u8,
            kd: u8,
        }[3][2],
        aircraftType: u8,
        failsafeLoiter: i8[2],
        guidanceFeature: u8[5],
        deck: u8,
        ceiling: u8,
        altHoldRate: u8,
        idleUp: u8,
        thrustLimit: u8,
        pitchOffset: i8,
        compensationReversing: u8,
        safeEnabled: u8,
        bindPlugSafeToggleDisabled: u8,
        thr2pitchLinear: u8,
        rfu: u8[281],
    },
    model: {
        apGain: u8[8],
        rollAFR: i8,
        pitchAFR: i8,
        collectiveAFR: i8,
        _padding: i8,
        degsPerSec: i16[3],
        attTrim: i16[3],
        revolutionMixUp: i8,
        revolutionMixDown: i8,
        yawTargetGain: u8,
        tailDriveType: u8,
        fpvChannel: u8,
        swashplatePhasing: i8,
        yawCWAdjustment: i8,
        yawCCWAdjustment: i8,
        axisTrim: i8[3],
        rfu: u8[93],
    },
}
`
