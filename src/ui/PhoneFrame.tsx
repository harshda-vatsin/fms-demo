import { useStore } from '../store'
import { PhoneApp, ScenarioControls } from './PhoneApp'

/** Phone-frame dock for the driver mobile app. Shares the one in-memory store with the office app. */
export function PhoneFrame() {
  const close = useStore(s => s.togglePhone)
  return (
    <aside className="hidden xl:flex flex-col items-center w-[340px] shrink-0 border-l border-slate-200 bg-slate-200/60 py-4 overflow-y-auto" data-testid="phone-dock" aria-label="Driver mobile app">
      <div className="flex items-center justify-between w-[300px] mb-2">
        <span className="text-xs font-semibold text-slate-600">Driver app (Android/iOS view)</span>
        <button className="text-xs text-slate-500 hover:text-slate-800" onClick={() => close(false)}>Hide</button>
      </div>
      <div className="relative w-[300px] h-[620px] rounded-[38px] bg-slate-900 p-3 shadow-2xl">
        <div className="absolute top-3 left-1/2 -translate-x-1/2 w-24 h-5 bg-slate-900 rounded-b-2xl z-10" />
        <div className="w-full h-full rounded-[28px] bg-white overflow-hidden flex flex-col">
          <PhoneApp />
        </div>
      </div>
      <ScenarioControls />
    </aside>
  )
}
