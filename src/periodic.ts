/** Controllers for interruptible periodic check loops. */
type PeriodicController = {
    /** Resolve the current interval wait early, if sleeping. */
    abortWait: (() => void) | null
    /** When a check is mid-run, schedule another pass right after. */
    runAgain: boolean
}

const controllers = new Map<string, PeriodicController>()

/**
 * Run `tick` forever, waiting `intervalMs` between passes.
 * {@link requestRefresh} can cut the wait short or queue another pass.
 */
export const runPeriodic = async (
    name: string,
    intervalMs: number,
    tick: () => Promise<void>,
): Promise<never> => {
    const controller: PeriodicController = { abortWait: null, runAgain: false }
    controllers.set(name, controller)

    while (true) {
        await tick()

        if (controller.runAgain) {
            controller.runAgain = false
            continue
        }

        await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, intervalMs)
            controller.abortWait = () => {
                clearTimeout(timer)
                resolve()
            }
        })
        controller.abortWait = null
    }
}

/** Names of all registered periodic checks (after their loops have started). */
export const getPeriodicCheckNames = (): string[] => [...controllers.keys()]

/**
 * Force registered periodic checks to run as soon as possible:
 * wake any that are sleeping between intervals, or queue a follow-up
 * pass for any that are currently mid-check.
 */
export const requestRefresh = (names?: string[]): string[] => {
    const targets = names ?? [...controllers.keys()]
    const refreshed: string[] = []

    for (const name of targets) {
        const controller = controllers.get(name)
        if (!controller) continue

        refreshed.push(name)
        if (controller.abortWait) {
            controller.abortWait()
            controller.abortWait = null
        } else {
            controller.runAgain = true
        }
    }

    return refreshed
}
