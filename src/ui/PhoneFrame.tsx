import { useStore } from '../store'

/** Phone-frame dock for the driver mobile app. The app itself is built in Phase (b). */
export function PhoneFrame() {
  const close = useStore(s => s.togglePhone)
  return (
    <aside className="hidden xl:flex flex-col items-center w-[340px] shrink-0 border-l border-slate-200 bg-slate-200/60 py-4" data-testid="phone-dock" aria-label="Driver mobile app">
      <div className="flex items-center justify-between w-[300px] mb-2">
        <span className="text-xs font-semibold text-slate-600">Driver app (Android/iOS view)</span>
        <button className="text-xs text-slate-500 hover:text-slate-800" onClick={() => close(false)}>Hide</button>
      </div>
      <div className="relative w-[300px] h-[620px] rounded-[38px] bg-slate-900 p-3 shadow-2xl">
        <div className="absolute top-3 left-1/2 -translate-x-1/2 w-24 h-5 bg-slate-900 rounded-b-2xl z-10" />
        <div className="w-full h-full rounded-[28px] bg-white overflow-hidden flex flex-col">
          <div className="bg-brand-700 text-white px-4 pt-7 pb-3"><div className="text-xs opacity-80">SFPL Driver</div><div className="font-semibold">Sign in</div></div>
          <div className="flex-1 flex flex-col items-center justify-center text-center px-6 text-slate-500 text-sm gap-2">
            <div className="text-slate-700 font-medium">Driver app arrives in Phase (b)</div>
            <p>Login, assigned trips, read-only stop sequence, start trip with odometer, delivery confirmation, expenses and the offline sync demo.</p>
          </div>
        </div>
      </div>
    </aside>
  )
}
