class TractionAudioProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.pFund = 0; this.pCar = 0; this.pH2 = 0; this.pGear = 0; this.pHum = 0;
        this.wheelSpeedKmh = 0; this.effortNorm = 0; this.wheelSlip = 0;
        this.profile = 'WAP7_GTO'; this.wasStopped = true;
        this.runDetune = 1.0; this.thermalDrift = 0.0; this.vRipple = 1.0;

        this.port.onmessage = ({ data: d }) => {
            if (!d) return;
            if (d.profile) this.profile = d.profile;
            if (d.wheelSpeedKmh !== undefined) this.wheelSpeedKmh = d.wheelSpeedKmh;
            if (d.effortNorm !== undefined) this.effortNorm = d.effortNorm;
            if (d.wheelSlip !== undefined) this.wheelSlip = d.wheelSlip;
            if (d.voltageKv !== undefined) this.vRipple = Math.max(0.85, Math.min(1.15, d.voltageKv / 25.0));
        };
    }

    wap7Freq(v) {
        if (v < 14) return 220 + v * 8.5;
        if (v < 28) return 310 + (v - 14) * 14;
        if (v < 46) return 380 + (v - 28) * 13;
        if (v < 70) return 460 + (v - 46) * 11;
        return 580 + (v - 70) * 5.5;
    }

    process(_, outputs) {
        const out = outputs[0];
        if (!out || !out[0]) return true;
        const L = out[0];
        const R = out[1] || L;
        const sr = sampleRate;
        const TAU = 6.283185307179586;
        const absE = Math.abs(this.effortNorm);
        const isRegen = this.effortNorm < -0.05;

        if (this.wheelSpeedKmh < 0.2) this.wasStopped = true;
        else if (this.wasStopped && this.wheelSpeedKmh >= 0.5) {
            this.wasStopped = false;
            this.runDetune = 0.992 + Math.random() * 0.016;
            this.thermalDrift = Math.random() * 0.15;
        }
        const slipMod = 1.0 + this.wheelSlip * 0.08 * Math.sin(currentTime * 45.0);

        for (let i = 0; i < L.length; i++) {
            const v = this.wheelSpeedKmh;
            let s = 0.0;
            this.pFund = (this.pFund + Math.max(15, v * 5.2 * this.runDetune * slipMod) / sr) % 1;
            this.pGear = (this.pGear + (v * 11.5 * this.runDetune) / sr) % 1;
            this.pHum = (this.pHum + (100 * this.vRipple) / sr) % 1;

            s += Math.sin(this.pGear * TAU) * Math.min(0.12, (v / 110) * 0.12);
            s += Math.sin(this.pHum * TAU) * (0.04 + absE * 0.05);

            if (this.profile === 'WAP7_GTO') {
                const cf = this.wap7Freq(v) * this.runDetune * slipMod;
                this.pCar = (this.pCar + cf / sr) % 1;
                this.pH2 = (this.pH2 + (cf * 1.5) / sr) % 1;
                const gate = isRegen ? (v > 6 ? absE : 0) : absE;
                const raw = (Math.sin(this.pCar * TAU) + Math.sin(this.pH2 * TAU) * (isRegen ? 0.55 : 0.30)) * (0.25 + this.thermalDrift);
                s += Math.tanh(raw * (1 + absE * 1.5)) * gate * 0.35;
            } else if (this.profile === 'EMU_IGBT') {
                const cf = (1150 + Math.min(v, 95) * 9.5) * this.runDetune * slipMod;
                this.pCar = (this.pCar + cf / sr) % 1;
                const gate = isRegen ? (v > 5 ? absE : 0) : absE;
                s += (Math.sin(this.pCar * TAU) * 0.22 + (isRegen ? Math.sin(this.pFund * TAU) * 0.25 : 0)) * gate;
            } else { // WAP4_DC
                const dc = Math.sin(this.pFund * TAU) + 0.4 * Math.sin(this.pFund * 2 * TAU);
                s += Math.tanh(dc * (1 + absE * 2)) * absE * 0.28;
            }
            const sample = Math.max(-0.9, Math.min(0.9, s));
            L[i] = sample;
            if (R !== L) R[i] = sample;
        }
        return true;
    }
}

registerProcessor('traction-audio-processor', TractionAudioProcessor);
