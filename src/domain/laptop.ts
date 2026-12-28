/** A computer with settings of the laptop is one, and so is every Mac: hosts are Linux. */
export const isLaptop = (system: string, settings: object) => system === 'darwin' || !('none' in settings);
