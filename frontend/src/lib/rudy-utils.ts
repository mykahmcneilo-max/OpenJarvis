export function formatPowerOutput(kilowatts: number): string {
    const minKilowatts = 0;
    const maxKilowatts = 10000; // Example safe range, adjust as needed
    const clampedKilowatts = Math.min(Math.max(kilowatts, minKilowatts), maxKilowatts);
    return `kWh ${clampedKilowatts.toFixed(2)}`;
}
