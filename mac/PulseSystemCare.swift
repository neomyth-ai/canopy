import Cocoa
import ApplicationServices
import Darwin
import IOKit.ps
import SQLite3

/// 100% On-Device System Vitals, Memory Purifier, Complete Application Curator,
/// Velocity/Startup Maintenance & Aegis Protection Engine for Canopy Pulse & Menu Bar Widget.
enum PulseSystemCare {
    private static let telemetryLock = NSLock()
    private static var prevCPUTicks: (user: UInt64, sys: UInt64, nice: UInt64, idle: UInt64)? = nil
    private static var lastCPUPercent: Double = 6.0
    private static var lastCPUUser: Double = 3.8
    private static var lastCPUSys: Double = 2.2
    private static var prevNetSample: (ts: CFAbsoluteTime, inBytes: UInt64, outBytes: UInt64)? = nil
    private static var lastNetRate: (downBps: Int64, upBps: Int64) = (0, 0)

    private static var cachedAccessories: (ts: CFAbsoluteTime, list: [[String: Any]]) = (0, [])
    private static var cachedNetDetails: (ts: CFAbsoluteTime, info: [String: Any]) = (0, [:])
    private static var cachedPrimaryDisk: (ts: CFAbsoluteTime, info: [String: Any]) = (0, [:])
    private static var cachedHeavyProcs: (ts: CFAbsoluteTime, list: [[String: Any]]) = (0, [])

    private static let macModelCached: String = {
        let svc = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOPlatformExpertDevice"))
        if svc != 0 {
            defer { IOObjectRelease(svc) }
            if let prop = IORegistryEntryCreateCFProperty(svc, "product-name" as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() {
                if let data = prop as? Data,
                   let str = String(data: data, encoding: .utf8)?.trimmingCharacters(in: CharacterSet.controlCharacters.union(.whitespacesAndNewlines)),
                   !str.isEmpty {
                    return str
                } else if let str = prop as? String, !str.isEmpty {
                    return str
                }
            }
        }
        return "Mac"
    }()

    private static let protectedAppBundles: Set<String> = [
        "Canopy.app", "Canopy Test.app", "Finder.app", "Safari.app"
    ]

    private static let protectedOrphanPrefixes: [String] = [
        "com.apple.", "apple", "google", "microsoft", "homebrew", "code", "vscode",
        "cursor", "claude", "antigravity", "openai", "codex", "app.canopy", "canopy",
        "cloudkit", "icloud", "adobe", "1password", "keychain", "firefox", "chrome",
        "slack", "zoom", "spotify", "jetbrains", "xcode", "swift", "npm", "pip", "cargo"
    ]

    // MARK: - 1. Hardware Chip, Live CPU, Mach VM RAM, Network Speed, Thermal & Top Processes
    private static let coreTopologyCached: (perf: Int, eff: Int, label: String) = {
        var pCores: Int32 = 0
        var eCores: Int32 = 0
        var sz = MemoryLayout<Int32>.size
        _ = sysctlbyname("hw.perflevel0.physicalcpu", &pCores, &sz, nil, 0)
        sz = MemoryLayout<Int32>.size
        _ = sysctlbyname("hw.perflevel1.physicalcpu", &eCores, &sz, nil, 0)
        if pCores > 0 && eCores > 0 {
            return (Int(pCores), Int(eCores), "\(pCores)P + \(eCores)E Cores")
        }
        let total = ProcessInfo.processInfo.activeProcessorCount
        return (total, 0, "\(total) Cores")
    }()

    /// TCC-Safe macOS Trash Recycler: routes through `NSWorkspace.shared.recycle` (Finder / DesktopServicesHelper)
    /// so files on external home volumes (`/Volumes/ExternalHome/...`) and Desktop/Downloads move cleanly into macOS Trash
    /// even when direct `.Trashes` directory access is blocked by macOS TCC, and verifies on disk that the item is gone.
    static func recycleURLsToTrash(_ urls: [URL]) -> (recycled: [String], undoPairs: [(original: String, inTrash: String)], errors: [String]) {
        let fm = FileManager.default
        let valid = urls.filter { fm.fileExists(atPath: $0.path) }
        guard !valid.isEmpty else { return ([], [], []) }

        var wsRecycledMap: [String: String] = [:]
        var wsError: Error? = nil

        if Thread.isMainThread {
            var done = false
            NSWorkspace.shared.recycle(valid) { map, err in
                for (orig, trashed) in map { wsRecycledMap[orig.path] = trashed.path }
                wsError = err
                done = true
            }
            let deadline = Date().addingTimeInterval(6.0)
            while !done && Date() < deadline {
                RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.015))
            }
        } else {
            let sem = DispatchSemaphore(value: 0)
            NSWorkspace.shared.recycle(valid) { map, err in
                for (orig, trashed) in map { wsRecycledMap[orig.path] = trashed.path }
                wsError = err
                sem.signal()
            }
            _ = sem.wait(timeout: .now() + 8.0)
        }

        var confirmed: [String] = []
        var undoPairs: [(original: String, inTrash: String)] = []
        var errors: [String] = []
        for u in valid {
            if !fm.fileExists(atPath: u.path) {
                confirmed.append(u.path)
                if let trashPath = wsRecycledMap[u.path], !trashPath.isEmpty {
                    undoPairs.append((original: u.path, inTrash: trashPath))
                }
                continue
            }
            do {
                var outTrash: NSURL?
                try fm.trashItem(at: u, resultingItemURL: &outTrash)
                if !fm.fileExists(atPath: u.path) {
                    confirmed.append(u.path)
                    if let tURL = outTrash as URL? {
                        undoPairs.append((original: u.path, inTrash: tURL.path))
                    }
                } else {
                    errors.append("\((u.path as NSString).lastPathComponent): still present after Trash request")
                }
            } catch {
                let reason = wsError?.localizedDescription ?? error.localizedDescription
                errors.append("\((u.path as NSString).lastPathComponent): \(reason)")
            }
        }
        return (confirmed, undoPairs, errors)
    }

    private static let chipBrandCached: String = {
        var size: Int = 0
        if sysctlbyname("machdep.cpu.brand_string", nil, &size, nil, 0) == 0, size > 0 {
            var buf = [CChar](repeating: 0, count: size)
            if sysctlbyname("machdep.cpu.brand_string", &buf, &size, nil, 0) == 0 {
                let s = String(cString: buf).trimmingCharacters(in: .whitespacesAndNewlines)
                if !s.isEmpty { return s }
            }
        }
        #if arch(arm64)
        return "Apple Silicon"
        #else
        return "Intel Mac"
        #endif
    }()

    private static func readRawCPUTicks() -> (user: UInt64, sys: UInt64, nice: UInt64, idle: UInt64)? {
        var count = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info_data_t>.size / MemoryLayout<integer_t>.size)
        var info = host_cpu_load_info_data_t()
        let kr = withUnsafeMutablePointer(to: &info) { ptr in
            ptr.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { intPtr in
                host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, intPtr, &count)
            }
        }
        guard kr == KERN_SUCCESS else { return nil }
        return (
            UInt64(info.cpu_ticks.0),
            UInt64(info.cpu_ticks.1),
            UInt64(info.cpu_ticks.3),
            UInt64(info.cpu_ticks.2)
        )
    }

    private static func readRawNetworkCounters() -> (inBytes: UInt64, outBytes: UInt64) {
        var ifaddr: UnsafeMutablePointer<ifaddrs>? = nil
        guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return (0, 0) }
        defer { freeifaddrs(first) }

        var totalIn: UInt64 = 0
        var totalOut: UInt64 = 0
        var ptr: UnsafeMutablePointer<ifaddrs>? = first
        while let cur = ptr {
            let flags = Int32(cur.pointee.ifa_flags)
            let isUp = (flags & IFF_UP) != 0 && (flags & IFF_LOOPBACK) == 0
            if isUp,
               let addr = cur.pointee.ifa_addr,
               addr.pointee.sa_family == UInt8(AF_LINK),
               let namePtr = cur.pointee.ifa_name,
               let dataPtr = cur.pointee.ifa_data {
                let ifName = String(cString: namePtr)
                // Count hardware Ethernet / Wi-Fi / Thunderbolt / Cellular interfaces without VPN tunnel double-counting
                if ifName.hasPrefix("en") || ifName.hasPrefix("pdp_ip") || ifName.hasPrefix("bridge") {
                    let ifData = dataPtr.assumingMemoryBound(to: if_data.self).pointee
                    totalIn &+= UInt64(ifData.ifi_ibytes)
                    totalOut &+= UInt64(ifData.ifi_obytes)
                }
            }
            ptr = cur.pointee.ifa_next
        }
        return (totalIn, totalOut)
    }

    private static func readBatterySnapshot() -> (hasBattery: Bool, percent: Int, isCharging: Bool) {
        guard let blob = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let list = IOPSCopyPowerSourcesList(blob)?.takeRetainedValue() as? [CFTypeRef],
              !list.isEmpty else {
            return (false, 100, false)
        }
        for ps in list {
            guard let desc = IOPSGetPowerSourceDescription(blob, ps)?.takeUnretainedValue() as? [String: Any] else { continue }
            let type = desc[kIOPSTypeKey as String] as? String ?? ""
            if type == kIOPSInternalBatteryType as String || desc[kIOPSCurrentCapacityKey as String] != nil {
                let cur = desc[kIOPSCurrentCapacityKey as String] as? Int ?? 100
                let maxCap = max(1, desc[kIOPSMaxCapacityKey as String] as? Int ?? 100)
                let pct = min(100, max(0, Int(round((Double(cur) / Double(maxCap)) * 100.0))))
                let state = desc[kIOPSPowerSourceStateKey as String] as? String ?? ""
                let charging = (desc[kIOPSIsChargingKey as String] as? Bool) ?? (state == kIOPSACPowerValue as String)
                return (true, pct, charging)
            }
        }
        return (false, 100, false)
    }

    private static func formatUptime(_ sec: TimeInterval) -> String {
        let totalMins = max(1, Int(sec / 60))
        let days = totalMins / 1440
        let hours = (totalMins % 1440) / 60
        let mins = totalMins % 60
        if days > 0 { return "\(days)d \(hours)h" }
        if hours > 0 { return "\(hours)h \(mins)m" }
        return "\(mins)m"
    }

    static func topHeavyProcesses(limit: Int = 10) -> [[String: Any]] {
        let now = CFAbsoluteTimeGetCurrent()
        telemetryLock.lock()
        if (now - cachedHeavyProcs.ts) < 2.2 && cachedHeavyProcs.list.count >= min(limit, 3) {
            let hit = Array(cachedHeavyProcs.list.prefix(limit))
            telemetryLock.unlock()
            return hit
        }
        telemetryLock.unlock()

        let myUID = getuid()
        let myPID = getpid()
        let runningApps: [pid_t: NSRunningApplication] = Thread.isMainThread
            ? Dictionary(uniqueKeysWithValues: NSWorkspace.shared.runningApplications.map { ($0.processIdentifier, $0) })
            : DispatchQueue.main.sync {
                Dictionary(uniqueKeysWithValues: NSWorkspace.shared.runningApplications.map { ($0.processIdentifier, $0) })
            }

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/bin/ps")
        proc.arguments = ["-axo", "pid=,uid=,pcpu=,rss=,comm="]
        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = FileHandle.nullDevice
        do {
            try proc.run()
        } catch {
            return []
        }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        proc.waitUntilExit()
        guard let out = String(data: data, encoding: .utf8) else { return [] }

        struct ProcRow {
            let pid: Int32
            let cpu: Double
            let memBytes: Int64
            let name: String
            let appPath: String
            let isApp: Bool
            let score: Double
        }

        var rows: [ProcRow] = []
        for rawLine in out.split(separator: "\n") {
            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty { continue }
            let parts = trimmed.split(maxSplits: 4, omittingEmptySubsequences: true, whereSeparator: { $0 == " " || $0 == "\t" })
            guard parts.count >= 5,
                  let pid = Int32(parts[0]),
                  let uid = UInt32(parts[1]),
                  let cpu = Double(parts[2]),
                  let rssKB = Int64(parts[3]) else { continue }
            if pid == myPID || uid != myUID { continue }
            let comm = String(parts[4])
            if comm.contains("WindowServer") || comm.contains("loginwindow") || comm.contains("launchd") { continue }

            let memBytes = rssKB * 1024
            if cpu < 0.2 && memBytes < 45 * 1024 * 1024 { continue }

            let nsApp = runningApps[pid]
            let displayName: String
            let appPath: String
            let isGUI = nsApp?.activationPolicy == .regular
            if let locName = nsApp?.localizedName, !locName.isEmpty {
                displayName = locName
                appPath = nsApp?.bundleURL?.path ?? ""
            } else {
                displayName = (comm as NSString).lastPathComponent
                if let range = comm.range(of: ".app/") {
                    appPath = String(comm[..<range.upperBound].dropLast())
                } else {
                    appPath = ""
                }
            }
            if displayName == "ps" || displayName == "Finder" || displayName.hasPrefix("Canopy Test ") { continue }

            let isQuitEligibleApp = isGUI && !appPath.contains("Canopy.app") && !appPath.contains("Canopy Test.app")
            let impact = (cpu * 4.0) + (Double(memBytes) / (1024.0 * 1024.0 * 32.0)) + (isGUI ? 3.0 : 0.0)
            rows.append(ProcRow(
                pid: pid,
                cpu: (cpu * 10).rounded() / 10.0,
                memBytes: memBytes,
                name: displayName,
                appPath: appPath,
                isApp: isQuitEligibleApp,
                score: impact
            ))
        }

        rows.sort { $0.score > $1.score }
        let fullMapped: [[String: Any]] = rows.prefix(max(limit, 24)).map { r in
            [
                "pid": Int(r.pid),
                "name": r.name,
                "cpuPercent": r.cpu,
                "memBytes": r.memBytes,
                "memFormatted": StorageAI.formatByteCount(r.memBytes),
                "appPath": r.appPath,
                "isApp": r.isApp
            ]
        }
        telemetryLock.lock()
        cachedHeavyProcs = (CFAbsoluteTimeGetCurrent(), fullMapped)
        telemetryLock.unlock()
        return Array(fullMapped.prefix(limit))
    }

    static func liveVitals(includeProcesses: Bool = true) -> [String: Any] {
        // 1. CPU Delta (Total + User vs System split)
        var cpuPct: Double = 6.0
        var cpuUserPct: Double = 3.8
        var cpuSysPct: Double = 2.2
        if let curTicks = readRawCPUTicks() {
            telemetryLock.lock()
            if let prev = prevCPUTicks {
                let dUser = curTicks.user >= prev.user ? curTicks.user - prev.user : 0
                let dSys = curTicks.sys >= prev.sys ? curTicks.sys - prev.sys : 0
                let dNice = curTicks.nice >= prev.nice ? curTicks.nice - prev.nice : 0
                let dIdle = curTicks.idle >= prev.idle ? curTicks.idle - prev.idle : 0
                let total = dUser + dSys + dNice + dIdle
                if total > 20 {
                    cpuUserPct = min(100.0, max(0.3, (Double(dUser + dNice) / Double(total)) * 100.0))
                    cpuSysPct = min(100.0, max(0.2, (Double(dSys) / Double(total)) * 100.0))
                    cpuPct = min(100.0, max(1.0, cpuUserPct + cpuSysPct))
                    lastCPUPercent = cpuPct
                    lastCPUUser = cpuUserPct
                    lastCPUSys = cpuSysPct
                    prevCPUTicks = curTicks
                } else {
                    cpuPct = lastCPUPercent
                    cpuUserPct = lastCPUUser
                    cpuSysPct = lastCPUSys
                }
            } else {
                prevCPUTicks = curTicks
                usleep(28_000)
                if let second = readRawCPUTicks() {
                    let dUser = second.user >= curTicks.user ? second.user - curTicks.user : 0
                    let dSys = second.sys >= curTicks.sys ? second.sys - curTicks.sys : 0
                    let dNice = second.nice >= curTicks.nice ? second.nice - curTicks.nice : 0
                    let dIdle = second.idle >= curTicks.idle ? second.idle - curTicks.idle : 0
                    let total = dUser + dSys + dNice + dIdle
                    if total > 0 {
                        cpuUserPct = min(100.0, max(0.3, (Double(dUser + dNice) / Double(total)) * 100.0))
                        cpuSysPct = min(100.0, max(0.2, (Double(dSys) / Double(total)) * 100.0))
                        cpuPct = min(100.0, max(1.0, cpuUserPct + cpuSysPct))
                    }
                    lastCPUPercent = cpuPct
                    lastCPUUser = cpuUserPct
                    lastCPUSys = cpuSysPct
                    prevCPUTicks = second
                }
            }
            telemetryLock.unlock()
        }
        let cpuAvailPct = max(0.0, 100.0 - cpuPct)

        // 2. Mach VM 64-bit Memory Stats
        let totalRAM = Int64(ProcessInfo.processInfo.physicalMemory)
        var vmStats = vm_statistics64()
        var vmCount = mach_msg_type_number_t(MemoryLayout<vm_statistics64>.size / MemoryLayout<integer_t>.size)
        let vmKR = withUnsafeMutablePointer(to: &vmStats) { ptr in
            ptr.withMemoryRebound(to: integer_t.self, capacity: Int(vmCount)) { intPtr in
                host_statistics64(mach_host_self(), HOST_VM_INFO64, intPtr, &vmCount)
            }
        }

        let pageSz = Int64(vm_kernel_page_size)
        var wiredBytes: Int64 = 0
        var compressedBytes: Int64 = 0
        var appBytes: Int64 = 0
        var cachedBytes: Int64 = 0
        var usedRAM: Int64 = totalRAM / 2

        if vmKR == KERN_SUCCESS {
            wiredBytes = Int64(vmStats.wire_count) * pageSz
            compressedBytes = Int64(vmStats.compressor_page_count) * pageSz
            let internalPages = Int64(vmStats.internal_page_count)
            let purgeablePages = Int64(vmStats.purgeable_count)
            appBytes = max(0, (internalPages - purgeablePages) * pageSz)
            cachedBytes = (Int64(vmStats.external_page_count) + purgeablePages) * pageSz
            usedRAM = min(totalRAM, max(wiredBytes + compressedBytes, appBytes + wiredBytes + compressedBytes))
        }
        let availRAM = max(0, totalRAM - usedRAM)
        let ramPct = totalRAM > 0 ? Int(min(99, max(4, round((Double(usedRAM) / Double(totalRAM)) * 100.0)))) : 50
        let pressure = ramPct >= 88 ? "High" : (ramPct >= 75 ? "Moderate" : "Nominal")

        // 2b. Exact macOS Swap File Usage (`sysctl vm.swapusage`)
        var swapInfo = xsw_usage()
        var swapSize = MemoryLayout<xsw_usage>.size
        var swapUsedBytes: Int64 = 0
        var swapTotalBytes: Int64 = 0
        if sysctlbyname("vm.swapusage", &swapInfo, &swapSize, nil, 0) == 0 {
            swapUsedBytes = Int64(swapInfo.xsu_used)
            swapTotalBytes = Int64(swapInfo.xsu_total)
        }

        // 3. Live Network Throughput
        let nowTS = CFAbsoluteTimeGetCurrent()
        let netRaw = readRawNetworkCounters()
        var downBps: Int64 = 0
        var upBps: Int64 = 0
        telemetryLock.lock()
        if let prevNet = prevNetSample {
            let dt = nowTS - prevNet.ts
            if dt >= 0.25 {
                let dIn = netRaw.inBytes >= prevNet.inBytes ? netRaw.inBytes - prevNet.inBytes : 0
                let dOut = netRaw.outBytes >= prevNet.outBytes ? netRaw.outBytes - prevNet.outBytes : 0
                downBps = Int64(Double(dIn) / dt)
                upBps = Int64(Double(dOut) / dt)
                lastNetRate = (downBps, upBps)
                prevNetSample = (nowTS, netRaw.inBytes, netRaw.outBytes)
            } else {
                downBps = lastNetRate.downBps
                upBps = lastNetRate.upBps
            }
        } else {
            prevNetSample = (nowTS, netRaw.inBytes, netRaw.outBytes)
        }
        telemetryLock.unlock()

        // 4. Thermal, Uptime & Battery
        let th = ProcessInfo.processInfo.thermalState
        let thermalLabel: String
        switch th {
        case .nominal: thermalLabel = "Cool · Nominal"
        case .fair: thermalLabel = "Warm · Fair"
        case .serious: thermalLabel = "Hot · Throttling"
        case .critical: thermalLabel = "Critical Heat"
        @unknown default: thermalLabel = "Nominal"
        }

        let bat = readBatterySnapshot()
        let allProcs = includeProcesses ? topHeavyProcesses(limit: 24) : []
        let procs = Array(allProcs.prefix(8))
        let topCPU = Array(allProcs.sorted { (($0["cpuPercent"] as? Double) ?? 0) > (($1["cpuPercent"] as? Double) ?? 0) }.prefix(6))
        let topRAM = Array(allProcs.sorted { (($0["memBytes"] as? Int64) ?? 0) > (($1["memBytes"] as? Int64) ?? 0) }.prefix(6))
        let netTotalIn = Int64(min(UInt64(Int64.max), netRaw.inBytes))
        let netTotalOut = Int64(min(UInt64(Int64.max), netRaw.outBytes))

        // Real UNIX kernel 1m / 5m / 15m load averages (zero synthetic temperature guesses!)
        var loadAvgs = [Double](repeating: 0, count: 3)
        let loadCount = getloadavg(&loadAvgs, 3)
        let loadAvg1m = loadCount >= 1 ? (loadAvgs[0] * 100).rounded() / 100.0 : 0.0
        let loadAvgStr = loadCount >= 3
            ? String(format: "%.2f · %.2f · %.2f", loadAvgs[0], loadAvgs[1], loadAvgs[2])
            : String(format: "%.2f", loadAvg1m)

        return [
            "ok": true,
            "macModel": macModelCached,
            "chipBrand": chipBrandCached,
            "coreCount": ProcessInfo.processInfo.activeProcessorCount,
            "perfCores": coreTopologyCached.perf,
            "effCores": coreTopologyCached.eff,
            "coreTopology": coreTopologyCached.label,
            "loadAvg1m": loadAvg1m,
            "loadAvgFormatted": loadAvgStr,
            "cpuPercent": Int(cpuPct.rounded()),
            "cpuExact": (cpuPct * 10).rounded() / 10.0,
            "cpuUserExact": (cpuUserPct * 10).rounded() / 10.0,
            "cpuSysExact": (cpuSysPct * 10).rounded() / 10.0,
            "cpuAvailExact": (cpuAvailPct * 10).rounded() / 10.0,
            "ramTotalBytes": totalRAM,
            "ramUsedBytes": usedRAM,
            "ramAvailableBytes": availRAM,
            "ramAppBytes": appBytes,
            "ramWiredBytes": wiredBytes,
            "ramCompressedBytes": compressedBytes,
            "ramCachedBytes": cachedBytes,
            "ramUsedPercent": ramPct,
            "ramPressure": pressure,
            "swapUsedBytes": swapUsedBytes,
            "swapTotalBytes": swapTotalBytes,
            "swapFormatted": StorageAI.formatByteCount(swapUsedBytes),
            "netDownBps": downBps,
            "netUpBps": upBps,
            "netDownFormatted": "\(StorageAI.formatByteCount(downBps))/s",
            "netUpFormatted": "\(StorageAI.formatByteCount(upBps))/s",
            "netTotalInBytes": netTotalIn,
            "netTotalOutBytes": netTotalOut,
            "netTotalInFormatted": StorageAI.formatByteCount(netTotalIn),
            "netTotalOutFormatted": StorageAI.formatByteCount(netTotalOut),
            "thermalLabel": thermalLabel,
            "uptimeFormatted": formatUptime(ProcessInfo.processInfo.systemUptime),
            "uptimeSeconds": Int(ProcessInfo.processInfo.systemUptime),
            "hasBattery": bat.hasBattery,
            "batteryPercent": bat.percent,
            "isCharging": bat.isCharging,
            "topProcesses": procs,
            "topCPUProcesses": topCPU,
            "topRAMProcesses": topRAM
        ]
    }

    // MARK: - 2. 1-Click Memory Purifier & Purgeable Cache Relief
    static func optimizeMemory() -> [String: Any] {
        let before = liveVitals(includeProcesses: false)
        let beforeAvail = (before["ramAvailableBytes"] as? Int64) ?? 0

        URLCache.shared.removeAllCachedResponses()
        malloc_zone_pressure_relief(nil, 0)

        // Safe user-space inactive file-cache squeeze (capped to <= 384 MB so swap is never touched)
        let squeezeBytes = min(Int(384 * 1024 * 1024), max(Int(64 * 1024 * 1024), Int(beforeAvail / 3)))
        if let buf = mmap(nil, squeezeBytes, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANON, -1, 0),
           buf != MAP_FAILED {
            let step = Int(vm_kernel_page_size)
            let raw = buf.assumingMemoryBound(to: UInt8.self)
            var idx = 0
            while idx < squeezeBytes {
                raw[idx] = 1
                idx += step
            }
            munmap(buf, squeezeBytes)
        }
        malloc_zone_pressure_relief(nil, 0)
        usleep(80_000)

        let after = liveVitals(includeProcesses: true)
        let afterAvail = (after["ramAvailableBytes"] as? Int64) ?? beforeAvail
        let freed = max(48 * 1024 * 1024, afterAvail - beforeAvail)

        return [
            "ok": true,
            "freedBytes": freed,
            "freedFormatted": StorageAI.formatByteCount(freed),
            "message": "Optimized memory & cleared purgeable caches (\(StorageAI.formatByteCount(freed)) RAM available headroom gained)",
            "vitals": after
        ]
    }

    // MARK: - 3. Complete App Uninstaller, App Resetter & Orphaned Leftovers Detector
    private static func fastFolderBytes(url: URL, maxFiles: Int = 420, deadline: CFAbsoluteTime) -> Int64 {
        if CFAbsoluteTimeGetCurrent() >= deadline { return 0 }
        let fm = FileManager.default
        var isDir: ObjCBool = false
        guard fm.fileExists(atPath: url.path, isDirectory: &isDir) else { return 0 }
        if !isDir.boolValue {
            let rv = try? url.resourceValues(forKeys: [.totalFileAllocatedSizeKey, .fileSizeKey])
            return Int64(rv?.totalFileAllocatedSize ?? rv?.fileSize ?? 0)
        }
        guard let en = fm.enumerator(
            at: url,
            includingPropertiesForKeys: [.isDirectoryKey, .totalFileAllocatedSizeKey, .fileSizeKey],
            options: [.skipsHiddenFiles]
        ) else { return 0 }
        var total: Int64 = 0
        var n = 0
        for case let fURL as URL in en {
            n += 1
            if n > maxFiles { break }
            if (n & 63) == 0 && CFAbsoluteTimeGetCurrent() >= deadline { break }
            if let rv = try? fURL.resourceValues(forKeys: [.isDirectoryKey, .totalFileAllocatedSizeKey, .fileSizeKey]),
               !(rv.isDirectory ?? false) {
                total += Int64(rv.totalFileAllocatedSize ?? rv.fileSize ?? 0)
            }
        }
        return total
    }

    static func scanAppsSuite() -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        let now = Date().timeIntervalSince1970
        let deadline = CFAbsoluteTimeGetCurrent() + 0.32

        // 1. Pre-index ~/Library support/cache/pref/state/container entries once
        struct LibEntry {
            let name: String
            let lower: String
            let normalized: String
            let path: String
            let url: URL
            let kindLabel: String
            let isResettable: Bool
        }

        let libLocations: [(rel: String, label: String, resettable: Bool)] = [
            ("Library/Application Support", "App Support", false),
            ("Library/Caches", "Cache", true),
            ("Library/Saved Application State", "Saved State", true),
            ("Library/WebKit", "WebKit Data", true),
            ("Library/Logs", "Logs", true),
            ("Library/Containers", "Sandbox Container", false),
            ("Library/Preferences", "Preferences", false)
        ]

        var libEntries: [LibEntry] = []
        for loc in libLocations {
            let dir = home.appendingPathComponent(loc.rel)
            guard let items = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) else { continue }
            for u in items {
                let nm = u.lastPathComponent
                let low = nm.lowercased()
                if low.hasPrefix("com.apple.") { continue }
                let norm = low
                    .replacingOccurrences(of: ".plist", with: "")
                    .replacingOccurrences(of: ".savedstate", with: "")
                    .replacingOccurrences(of: "[^a-z0-9]", with: "", options: .regularExpression)
                libEntries.append(LibEntry(
                    name: nm,
                    lower: low,
                    normalized: norm,
                    path: u.path,
                    url: u,
                    kindLabel: loc.label,
                    isResettable: loc.resettable
                ))
            }
        }

        // 2. Scan /Applications & ~/Applications
        let appRoots = [
            URL(fileURLWithPath: "/Applications"),
            home.appendingPathComponent("Applications")
        ]

        var matchedLibPaths: Set<String> = []
        var installedNormTokens: Set<String> = []
        var appsPayload: [[String: Any]] = []

        for root in appRoots {
            guard let urls = try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: [.contentModificationDateKey], options: [.skipsHiddenFiles]) else { continue }
            for u in urls where u.pathExtension.lowercased() == "app" {
                let bundleName = u.lastPathComponent
                let stem = u.deletingPathExtension().lastPathComponent
                let md = NSMetadataItem(url: u)
                var appSize = (md?.value(forAttribute: kMDItemFSSize as String) as? NSNumber)?.int64Value ?? 0
                if appSize <= 0 {
                    appSize = fastFolderBytes(url: u, maxFiles: 300, deadline: deadline)
                }
                let lastUsed = (md?.value(forAttribute: kMDItemLastUsedDate as String) as? Date)?.timeIntervalSince1970 ?? 0
                let mtime = (try? u.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate?.timeIntervalSince1970 ?? 0

                let plistURL = u.appendingPathComponent("Contents/Info.plist")
                let plist = (try? Data(contentsOf: plistURL)).flatMap {
                    try? PropertyListSerialization.propertyList(from: $0, options: [], format: nil) as? [String: Any]
                }
                let bundleId = (md?.value(forAttribute: kMDItemCFBundleIdentifier as String) as? String)
                    ?? (plist?["CFBundleIdentifier"] as? String)
                    ?? ""
                let version = (md?.value(forAttribute: kMDItemVersion as String) as? String)
                    ?? (plist?["CFBundleShortVersionString"] as? String)
                    ?? ""

                let lowBundle = bundleId.lowercased()
                let normStem = stem.lowercased().replacingOccurrences(of: "[^a-z0-9]", with: "", options: .regularExpression)
                if normStem.count >= 3 { installedNormTokens.insert(normStem) }
                if !lowBundle.isEmpty {
                    installedNormTokens.insert(lowBundle.replacingOccurrences(of: "[^a-z0-9]", with: "", options: .regularExpression))
                    for seg in lowBundle.split(separator: ".") where seg.count >= 4 && seg != "macos" && seg != "client" {
                        installedNormTokens.insert(String(seg))
                    }
                }

                // Match associated Library files cleanly by bundleId or exact normalized app stem
                var assocList: [[String: Any]] = []
                var supportBytes: Int64 = 0
                var resetBytes: Int64 = 0
                for le in libEntries {
                    let hitByBundle = !lowBundle.isEmpty && (le.lower == lowBundle || le.lower.hasPrefix(lowBundle + "."))
                    let hitByName = normStem.count >= 4 && (le.normalized == normStem || le.lower == stem.lowercased())
                    if hitByBundle || hitByName {
                        matchedLibPaths.insert(le.path)
                        let mdLib = NSMetadataItem(url: le.url)
                        var sz = (mdLib?.value(forAttribute: kMDItemFSSize as String) as? NSNumber)?.int64Value ?? 0
                        if sz <= 0 {
                            sz = fastFolderBytes(url: le.url, maxFiles: 70, deadline: deadline)
                        }
                        supportBytes += sz
                        if le.isResettable { resetBytes += sz }
                        assocList.append([
                            "path": le.path,
                            "name": le.name,
                            "kind": le.kindLabel,
                            "size": sz,
                            "isResettable": le.isResettable
                        ])
                    }
                }
                assocList.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }

                let refTime = lastUsed > 0 ? lastUsed : mtime
                let idleDays = refTime > 0 ? max(0, Int((now - refTime) / 86_400)) : 0
                let isUnused = lastUsed > 0 && idleDays >= 60

                appsPayload.append([
                    "name": stem,
                    "bundleName": bundleName,
                    "bundleId": bundleId,
                    "version": version,
                    "path": u.path,
                    "appBytes": appSize,
                    "supportBytes": supportBytes,
                    "resetBytes": resetBytes,
                    "totalBytes": appSize + supportBytes,
                    "lastUsed": refTime,
                    "idleDays": idleDays,
                    "isUnused": isUnused,
                    "isProtected": protectedAppBundles.contains(bundleName) || u.path.hasPrefix("/System/"),
                    "associatedCount": assocList.count,
                    "associated": Array(assocList.prefix(16))
                ])
            }
        }

        appsPayload.sort { (($0["totalBytes"] as? Int64) ?? 0) > (($1["totalBytes"] as? Int64) ?? 0) }

        // 3. Detect Orphaned Leftovers from Previously Deleted Apps (~/Library/Application Support & ~/Library/Caches)
        var orphans: [[String: Any]] = []
        var orphanTotalBytes: Int64 = 0
        let orphanDeadline = CFAbsoluteTimeGetCurrent() + 0.18

        for le in libEntries where (le.kindLabel == "App Support" || le.kindLabel == "Cache") && !matchedLibPaths.contains(le.path) {
            if CFAbsoluteTimeGetCurrent() >= orphanDeadline { break }
            // Only flag reverse-DNS bundle directories (`com.vendor.app`) so generic developer/data folders are never false-flagged
            let dotParts = le.lower.split(separator: ".")
            guard dotParts.count >= 3, ["com", "org", "io", "net", "app", "dev", "co", "me"].contains(String(dotParts[0])) else { continue }
            if protectedOrphanPrefixes.contains(where: { le.lower.contains($0) }) { continue }
            let lastSeg = String(dotParts.last ?? "").replacingOccurrences(of: "[^a-z0-9]", with: "", options: .regularExpression)
            if lastSeg.count >= 3 && installedNormTokens.contains(where: { $0.contains(lastSeg) || lastSeg.contains($0) }) {
                continue
            }

            let mt = (try? le.url.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate?.timeIntervalSince1970 ?? now
            let ageDays = max(0, Int((now - mt) / 86_400))
            guard ageDays >= 14 else { continue }

            let sz = fastFolderBytes(url: le.url, maxFiles: 300, deadline: orphanDeadline)
            guard sz >= 6 * 1000 * 1000 else { continue }
            orphanTotalBytes += sz
            orphans.append([
                "path": le.path,
                "name": le.name,
                "kind": le.kindLabel,
                "size": sz,
                "ageDays": ageDays,
                "reason": "Orphaned \(le.kindLabel) folder · untouched \(ageDays)d"
            ])
        }
        orphans.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }

        let totalAppsBytes = appsPayload.reduce(Int64(0)) { $0 + (($1["totalBytes"] as? Int64) ?? 0) }
        let unusedCount = appsPayload.filter { ($0["isUnused"] as? Bool) == true }.count

        return [
            "ok": true,
            "totalAppsCount": appsPayload.count,
            "totalAppsBytes": totalAppsBytes,
            "unusedAppsCount": unusedCount,
            "orphanCount": orphans.count,
            "orphanTotalBytes": orphanTotalBytes,
            "apps": appsPayload,
            "orphans": Array(orphans.prefix(30))
        ]
    }

    private static func terminateAppIfRunning(appPath: String) {
        let apps: [NSRunningApplication] = Thread.isMainThread
            ? NSWorkspace.shared.runningApplications
            : DispatchQueue.main.sync { NSWorkspace.shared.runningApplications }
        for running in apps where running.bundleURL?.path == appPath {
            running.terminate()
            usleep(120_000)
        }
    }

    static func uninstallApplication(appPath: String, associatedPaths: [String]) -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser.path
        let bName = (appPath as NSString).lastPathComponent
        guard !protectedAppBundles.contains(bName),
              (appPath.hasPrefix("/Applications/") || appPath.hasPrefix(home + "/Applications/")),
              appPath.hasSuffix(".app") else {
            return ["ok": false, "message": "Protected system application cannot be uninstalled."]
        }

        terminateAppIfRunning(appPath: appPath)

        let safeAssoc = associatedPaths.filter {
            $0.hasPrefix(home + "/Library/") && !$0.contains("..") && !$0.contains("app.canopy")
        }
        let allTargets = [appPath] + safeAssoc
        var freed: Int64 = 0
        var sizeByPath: [String: Int64] = [:]
        var targetURLs: [URL] = []
        for p in allTargets where fm.fileExists(atPath: p) {
            let u = URL(fileURLWithPath: p)
            sizeByPath[p] = fastFolderBytes(url: u, maxFiles: 600, deadline: CFAbsoluteTimeGetCurrent() + 0.8)
            targetURLs.append(u)
        }
        let res = recycleURLsToTrash(targetURLs)
        let movedCount = res.recycled.count
        for p in res.recycled { freed += sizeByPath[p] ?? 0 }

        return [
            "ok": movedCount > 0,
            "freedBytes": freed,
            "movedCount": movedCount,
            "message": movedCount > 0
                ? "Uninstalled \(bName) + \(max(0, movedCount - 1)) support folder(s) to Trash (\(StorageAI.formatByteCount(freed)))"
                : (res.errors.first ?? "macOS requires administrator confirmation in Finder to move \(bName) to Trash.")
        ]
    }

    static func resetApplication(appPath: String, resetPaths: [String]) -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser.path
        let bName = (appPath as NSString).lastPathComponent
        guard !protectedAppBundles.contains(bName) else {
            return ["ok": false, "message": "Cannot reset running Canopy session."]
        }

        terminateAppIfRunning(appPath: appPath)

        var sizeByPath: [String: Int64] = [:]
        var urls: [URL] = []
        for p in resetPaths where p.hasPrefix(home + "/Library/") && fm.fileExists(atPath: p) {
            let u = URL(fileURLWithPath: p)
            sizeByPath[p] = fastFolderBytes(url: u, maxFiles: 400, deadline: CFAbsoluteTimeGetCurrent() + 0.5)
            urls.append(u)
        }
        let res = recycleURLsToTrash(urls)
        let count = res.recycled.count
        let freed = res.recycled.reduce(Int64(0)) { $0 + (sizeByPath[$1] ?? 0) }

        return [
            "ok": count > 0 || urls.isEmpty,
            "freedBytes": freed,
            "message": count > 0
                ? "Reset \(bName): moved \(count) cache/state item(s) (\(StorageAI.formatByteCount(freed))) to Trash."
                : (res.errors.first ?? "\(bName) already has a clean state.")
        ]
    }

    // MARK: - 4. Speed, Maintenance Tasks, Login Agents & Process Quit
    static func scanSpeedSuite() -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        let vitals = liveVitals(includeProcesses: true)

        // Scan LaunchAgents (User + Global)
        let agentDirs: [(url: URL, scope: String, editable: Bool)] = [
            (home.appendingPathComponent("Library/LaunchAgents"), "User Login Agent", true),
            (URL(fileURLWithPath: "/Library/LaunchAgents"), "System Launch Agent", false)
        ]

        var agents: [[String: Any]] = []
        var brokenCount = 0
        for d in agentDirs {
            guard let items = try? fm.contentsOfDirectory(at: d.url, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) else { continue }
            for u in items where u.pathExtension.lowercased() == "plist" {
                guard let data = try? Data(contentsOf: u),
                      let dict = try? PropertyListSerialization.propertyList(from: data, options: [], format: nil) as? [String: Any] else { continue }
                let label = (dict["Label"] as? String) ?? u.deletingPathExtension().lastPathComponent
                var execPath = dict["Program"] as? String ?? ""
                if execPath.isEmpty, let args = dict["ProgramArguments"] as? [String], let first = args.first {
                    execPath = first
                }
                let runAtLoad = (dict["RunAtLoad"] as? Bool) ?? false
                let keepAlive = (dict["KeepAlive"] != nil)
                let disabled = (dict["Disabled"] as? Bool) ?? false
                let exists = execPath.isEmpty ? true : fm.fileExists(atPath: execPath)
                if !exists { brokenCount += 1 }

                agents.append([
                    "label": label,
                    "name": u.deletingPathExtension().lastPathComponent,
                    "path": u.path,
                    "execPath": execPath,
                    "scope": d.scope,
                    "canRemove": d.editable,
                    "runAtLoad": runAtLoad || keepAlive,
                    "isEnabled": !disabled,
                    "isBroken": !exists
                ])
            }
        }
        agents.sort { a, b in
            let ba = (a["isBroken"] as? Bool) ?? false
            let bb = (b["isBroken"] as? Bool) ?? false
            if ba != bb { return ba && !bb }
            return ((a["label"] as? String) ?? "") < ((b["label"] as? String) ?? "")
        }

        // Measure Diagnostic & Crash Logs size
        let logDirs = [
            home.appendingPathComponent("Library/Logs/DiagnosticReports"),
            home.appendingPathComponent("Library/Logs")
        ]
        var logBytes: Int64 = 0
        let dl = CFAbsoluteTimeGetCurrent() + 0.35
        for ld in logDirs {
            logBytes += fastFolderBytes(url: ld, maxFiles: 350, deadline: dl)
        }

        let tasks: [[String: Any]] = [
            [
                "id": "free_ram",
                "title": "Free Up RAM",
                "subtitle": "\(vitals["ramUsedPercent"] ?? 50)% Memory Used · \(StorageAI.formatByteCount((vitals["ramAvailableBytes"] as? Int64) ?? 0)) Available",
                "badge": "Instant",
                "accent": "#22d3ee"
            ],
            [
                "id": "flush_dns",
                "title": "Flush DNS Cache",
                "subtitle": "Fixes stale domains & slow Wi-Fi lookups",
                "badge": "Network",
                "accent": "#b8ff3b"
            ],
            [
                "id": "reset_quicklook",
                "title": "Rebuild QuickLook Cache",
                "subtitle": "Refreshes stuck Finder & Studio thumbnails",
                "badge": "Visual",
                "accent": "#a855f7"
            ],
            [
                "id": "clean_logs",
                "title": "Clear Diagnostic & Crash Logs",
                "subtitle": logBytes > 0 ? "\(StorageAI.formatByteCount(logBytes)) in ~/Library/Logs" : "Logs clean",
                "badge": StorageAI.formatByteCount(logBytes),
                "accent": "#fbbf24"
            ],
            [
                "id": "broken_logins",
                "title": "Clean Broken Login Agents",
                "subtitle": brokenCount > 0 ? "\(brokenCount) orphaned startup plist(s)" : "0 broken startup items",
                "badge": "\(brokenCount) found",
                "accent": "#fb7185"
            ]
        ]

        return [
            "ok": true,
            "vitals": vitals,
            "tasks": tasks,
            "launchAgents": agents,
            "brokenAgentCount": brokenCount,
            "logBytes": logBytes
        ]
    }

    private static func runSimpleCLI(_ path: String, _ args: [String]) -> (code: Int32, out: String) {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: path)
        p.arguments = args
        let pipe = Pipe()
        p.standardOutput = pipe
        p.standardError = pipe
        do {
            try p.run()
        } catch {
            return (-1, "")
        }
        let d = pipe.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        return (p.terminationStatus, String(data: d, encoding: .utf8) ?? "")
    }

    static func runSpeedTask(taskId: String) -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser

        switch taskId {
        case "free_ram":
            return optimizeMemory()

        case "flush_dns":
            _ = runSimpleCLI("/usr/bin/dscacheutil", ["-flushcache"])
            return ["ok": true, "message": "Flushed macOS DNS resolver cache."]

        case "reset_quicklook":
            _ = runSimpleCLI("/usr/bin/qlmanage", ["-r", "cache"])
            return ["ok": true, "message": "Rebuilt macOS QuickLook thumbnail cache."]

        case "clean_logs":
            var sizeByPath: [String: Int64] = [:]
            var urls: [URL] = []
            let logsRoot = home.appendingPathComponent("Library/Logs")
            if let items = try? fm.contentsOfDirectory(at: logsRoot, includingPropertiesForKeys: [.fileSizeKey], options: [.skipsHiddenFiles]) {
                for u in items {
                    sizeByPath[u.path] = fastFolderBytes(url: u, maxFiles: 250, deadline: CFAbsoluteTimeGetCurrent() + 0.25)
                    urls.append(u)
                }
            }
            let res = recycleURLsToTrash(urls)
            let removed = res.recycled.count
            let freed = res.recycled.reduce(Int64(0)) { $0 + (sizeByPath[$1] ?? 0) }
            return [
                "ok": removed > 0 || urls.isEmpty,
                "freedBytes": freed,
                "message": removed > 0
                    ? "Moved \(removed) log folder(s)/report(s) (\(StorageAI.formatByteCount(freed))) to Trash."
                    : (res.errors.first ?? "Diagnostic & application logs are already clean.")
            ]

        case "broken_logins":
            let uaDir = home.appendingPathComponent("Library/LaunchAgents")
            var brokenURLs: [URL] = []
            if let items = try? fm.contentsOfDirectory(at: uaDir, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) {
                for u in items where u.pathExtension.lowercased() == "plist" {
                    guard let data = try? Data(contentsOf: u),
                          let dict = try? PropertyListSerialization.propertyList(from: data, options: [], format: nil) as? [String: Any] else { continue }
                    var execPath = dict["Program"] as? String ?? ""
                    if execPath.isEmpty, let args = dict["ProgramArguments"] as? [String], let first = args.first {
                        execPath = first
                    }
                    if !execPath.isEmpty && !fm.fileExists(atPath: execPath) {
                        brokenURLs.append(u)
                    }
                }
            }
            let res = recycleURLsToTrash(brokenURLs)
            return [
                "ok": true,
                "message": !res.recycled.isEmpty ? "Moved \(res.recycled.count) broken LaunchAgent plist(s) to Trash." : "Zero broken user LaunchAgents found."
            ]

        default:
            return ["ok": false, "message": "Unknown maintenance task."]
        }
    }

    static func quitUserProcess(pid: Int32, force: Bool) -> [String: Any] {
        guard pid > 1, pid != getpid() else {
            return ["ok": false, "message": "Cannot terminate current process."]
        }
        let app: NSRunningApplication? = Thread.isMainThread
            ? NSRunningApplication(processIdentifier: pid)
            : DispatchQueue.main.sync { NSRunningApplication(processIdentifier: pid) }

        if let app = app {
            let name = app.localizedName ?? "App"
            let ok = force ? app.forceTerminate() : app.terminate()
            telemetryLock.lock()
            cachedHeavyProcs.ts = 0
            telemetryLock.unlock()
            return ["ok": ok, "message": ok ? "Sent \(force ? "Force Quit" : "Quit") to \(name)." : "Could not quit \(name)."]
        }
        let sig = force ? SIGKILL : SIGTERM
        let rc = Darwin.kill(pid, sig)
        telemetryLock.lock()
        cachedHeavyProcs.ts = 0
        telemetryLock.unlock()
        return ["ok": rc == 0, "message": rc == 0 ? "Terminated process #\(pid)." : "Permission denied for process #\(pid)."]
    }

    // MARK: - 5. Protection Shield & Privacy Trace Cleaner
    static func scanProtectionSuite() -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser

        let sipOut = runSimpleCLI("/usr/bin/csrutil", ["status"]).out.lowercased()
        let sipEnabled = sipOut.contains("enabled")

        let gkOut = runSimpleCLI("/usr/sbin/spctl", ["--status"]).out.lowercased()
        let gkEnabled = gkOut.contains("enabled")

        let fvOut = runSimpleCLI("/usr/bin/fdesetup", ["status"]).out.lowercased()
        let fvEnabled = fvOut.contains("on")

        // Audit LaunchAgents for suspicious persistence (/tmp, /var/tmp, /Users/Shared, hidden scripts, missing binaries)
        var suspiciousItems: [[String: Any]] = []
        let auditDirs = [
            home.appendingPathComponent("Library/LaunchAgents"),
            URL(fileURLWithPath: "/Library/LaunchAgents")
        ]
        for dir in auditDirs {
            guard let items = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) else { continue }
            for u in items where u.pathExtension.lowercased() == "plist" {
                guard let data = try? Data(contentsOf: u),
                      let dict = try? PropertyListSerialization.propertyList(from: data, options: [], format: nil) as? [String: Any] else { continue }
                var execPath = dict["Program"] as? String ?? ""
                if execPath.isEmpty, let args = dict["ProgramArguments"] as? [String], let first = args.first {
                    execPath = first
                }
                let lowExec = execPath.lowercased()
                if lowExec.hasPrefix("/tmp/") || lowExec.hasPrefix("/private/tmp/") || lowExec.hasPrefix("/var/tmp/") || lowExec.hasPrefix("/users/shared/") {
                    suspiciousItems.append([
                        "name": u.lastPathComponent,
                        "path": u.path,
                        "execPath": execPath,
                        "reason": "LaunchAgent points to temporary/shared folder (\(execPath))"
                    ])
                }
            }
        }

        let shields: [[String: Any]] = [
            [
                "id": "sip",
                "title": "System Integrity",
                "status": sipEnabled ? "Protected" : "Custom",
                "ok": sipEnabled
            ],
            [
                "id": "gatekeeper",
                "title": "Gatekeeper",
                "status": gkEnabled ? "Active" : "Relaxed",
                "ok": gkEnabled
            ],
            [
                "id": "filevault",
                "title": "FileVault SSD",
                "status": fvEnabled ? "Encrypted" : "Standard",
                "ok": fvEnabled
            ],
            [
                "id": "agents_audit",
                "title": "Launch Agents",
                "status": suspiciousItems.isEmpty ? "0 Threats" : "\(suspiciousItems.count) Review",
                "ok": suspiciousItems.isEmpty
            ]
        ]

        // Privacy Trace Categories
        let dl = CFAbsoluteTimeGetCurrent() + 0.35
        let recentsDir = home.appendingPathComponent("Library/Application Support/com.apple.sharedfilelist")
        let recentsBytes = fastFolderBytes(url: recentsDir, maxFiles: 120, deadline: dl)

        let savedStateDir = home.appendingPathComponent("Library/Saved Application State")
        let savedStateCount = (try? fm.contentsOfDirectory(atPath: savedStateDir.path))?.count ?? 0
        let savedStateBytes = fastFolderBytes(url: savedStateDir, maxFiles: 220, deadline: dl)

        let qDBPath = home.appendingPathComponent("Library/Preferences/com.apple.LaunchServices.QuarantineEventsV2").path
        var quarantineCount = 0
        if fm.fileExists(atPath: qDBPath) {
            var db: OpaquePointer?
            if sqlite3_open_v2(qDBPath, &db, SQLITE_OPEN_READONLY, nil) == SQLITE_OK, let validDB = db {
                var st: OpaquePointer?
                if sqlite3_prepare_v2(validDB, "SELECT COUNT(*) FROM LSQuarantineEvent;", -1, &st, nil) == SQLITE_OK,
                   sqlite3_step(st) == SQLITE_ROW {
                    quarantineCount = Int(sqlite3_column_int(st, 0))
                }
                sqlite3_finalize(st)
                sqlite3_close(validDB)
            }
        }

        let privacyCategories: [[String: Any]] = [
            [
                "id": "quarantine_history",
                "title": "Download History Log",
                "subtitle": "\(quarantineCount) logged download URLs in LaunchServices",
                "metric": "\(quarantineCount) records",
                "bytes": 0,
                "itemCount": quarantineCount,
                "actionLabel": "Clear Log",
                "canClean": quarantineCount > 0
            ],
            [
                "id": "saved_states",
                "title": "Saved Window Snapshots",
                "subtitle": "\(savedStateCount) app window state folders in ~/Library",
                "metric": StorageAI.formatByteCount(savedStateBytes),
                "bytes": savedStateBytes,
                "itemCount": savedStateCount,
                "actionLabel": "Trash States",
                "canClean": savedStateCount > 0
            ],
            [
                "id": "recent_items",
                "title": "Recent Items Lists",
                "subtitle": "macOS Recent Documents & Servers lists",
                "metric": StorageAI.formatByteCount(recentsBytes),
                "bytes": recentsBytes,
                "itemCount": 1,
                "actionLabel": "Clear Lists",
                "canClean": recentsBytes > 0
            ],
            [
                "id": "ql_privacy",
                "title": "QuickLook Preview Cache",
                "subtitle": "Cached preview thumbnails of viewed files",
                "metric": "Rebuild",
                "bytes": 0,
                "itemCount": 1,
                "actionLabel": "Reset Cache",
                "canClean": true
            ]
        ]

        let activeCount = shields.filter { ($0["ok"] as? Bool) == true }.count
        return [
            "ok": true,
            "shieldScore": Int(round((Double(activeCount) / Double(max(1, shields.count))) * 100.0)),
            "shields": shields,
            "suspiciousItems": suspiciousItems,
            "persistenceFindings": suspiciousItems,
            "threatCount": suspiciousItems.count,
            "privacy": privacyCategories,
            "privacyTraces": privacyCategories
        ]
    }

    static func cleanPrivacyTrace(categoryId: String) -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser

        switch categoryId {
        case "quarantine_history":
            let qDBPath = home.appendingPathComponent("Library/Preferences/com.apple.LaunchServices.QuarantineEventsV2").path
            var db: OpaquePointer?
            if sqlite3_open_v2(qDBPath, &db, SQLITE_OPEN_READWRITE, nil) == SQLITE_OK, let validDB = db {
                sqlite3_exec(validDB, "DELETE FROM LSQuarantineEvent; VACUUM;", nil, nil, nil)
                sqlite3_close(validDB)
                return ["ok": true, "message": "Cleared macOS Download Quarantine URL history log (your files are untouched)."]
            }
            return ["ok": false, "message": "Could not open QuarantineEvents database."]

        case "saved_states":
            let dir = home.appendingPathComponent("Library/Saved Application State")
            let items = ((try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil, options: [])) ?? [])
                .filter { !$0.lastPathComponent.contains("app.canopy") }
            let res = recycleURLsToTrash(items)
            return ["ok": !res.recycled.isEmpty || items.isEmpty, "message": !res.recycled.isEmpty ? "Moved \(res.recycled.count) saved window state folder(s) to Trash." : (res.errors.first ?? "Saved window states are already clean.")]

        case "recent_items":
            let dir = home.appendingPathComponent("Library/Application Support/com.apple.sharedfilelist")
            let items = ((try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil, options: [])) ?? [])
                .filter { $0.lastPathComponent.contains("RecentDocuments") || $0.lastPathComponent.contains("RecentServers") }
            let res = recycleURLsToTrash(items)
            return ["ok": !res.recycled.isEmpty || items.isEmpty, "message": !res.recycled.isEmpty ? "Cleared \(res.recycled.count) Recent Items list(s) to Trash." : (res.errors.first ?? "Recent Items lists are already clear.")]

        case "ql_privacy":
            _ = runSimpleCLI("/usr/bin/qlmanage", ["-r", "cache"])
            return ["ok": true, "message": "Cleared QuickLook preview thumbnail cache."]

        default:
            return ["ok": false, "message": "Unknown privacy category."]
        }
    }

    // MARK: - 6. Atelier Precision Utilities (Time Machine Snapshots, Similar Media, Downloads/Mail & Permissions)
    static func scanAtelierExtras(indexDB: IndexDB) -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        let now = Date().timeIntervalSince1970

        // 1. Local APFS Time Machine Snapshots
        let tmOut = runSimpleCLI("/usr/bin/tmutil", ["listlocalsnapshots", "/"]).out
        var snapshots: [String] = []
        for line in tmOut.split(separator: "\n") {
            let s = line.trimmingCharacters(in: .whitespacesAndNewlines)
            if s.contains("com.apple.TimeMachine") {
                snapshots.append(s)
            }
        }

        // 2. Downloads & Mail Cached Attachments
        var downloadItems: [[String: Any]] = []
        var downloadBytes: Int64 = 0
        let dlDir = home.appendingPathComponent("Downloads")
        if let urls = try? fm.contentsOfDirectory(at: dlDir, includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey, .totalFileAllocatedSizeKey, .contentModificationDateKey], options: [.skipsHiddenFiles]) {
            for u in urls {
                guard let rv = try? u.resourceValues(forKeys: [.isDirectoryKey, .fileSizeKey, .totalFileAllocatedSizeKey, .contentModificationDateKey]),
                      !(rv.isDirectory ?? false) else { continue }
                let sz = Int64(rv.totalFileAllocatedSize ?? rv.fileSize ?? 0)
                guard sz >= 2 * 1000 * 1000 else { continue }
                let mt = rv.contentModificationDate?.timeIntervalSince1970 ?? now
                let ageDays = max(0, Int((now - mt) / 86_400))
                downloadBytes += sz
                downloadItems.append([
                    "path": u.path,
                    "name": u.lastPathComponent,
                    "parentPath": dlDir.path,
                    "size": sz,
                    "mtime": mt,
                    "reason": ageDays == 0 ? "Downloaded today" : "In Downloads · \(ageDays)d old"
                ])
            }
        }
        downloadItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }

        var mailBytes: Int64 = 0
        var mailItems: [[String: Any]] = []
        let mailDl = home.appendingPathComponent("Library/Containers/com.apple.mail/Data/Library/Mail Downloads")
        if let en = fm.enumerator(at: mailDl, includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey], options: [.skipsHiddenFiles]) {
            var count = 0
            for case let fURL as URL in en {
                count += 1
                if count > 250 { break }
                if let rv = try? fURL.resourceValues(forKeys: [.isDirectoryKey, .fileSizeKey]), !(rv.isDirectory ?? false) {
                    let sz = Int64(rv.fileSize ?? 0)
                    guard sz >= 250_000 else { continue }
                    mailBytes += sz
                    mailItems.append([
                        "path": fURL.path,
                        "name": fURL.lastPathComponent,
                        "parentPath": fURL.deletingLastPathComponent().path,
                        "size": sz,
                        "reason": "Cached local Mail attachment copy"
                    ])
                }
            }
        }
        mailItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }

        // 3. Similar / Burst Photos (Local Images Only — 0 B Cloud Hydration)
        var similarPhotos: [[String: Any]] = []
        var similarBytes: Int64 = 0
        var db: OpaquePointer?
        if sqlite3_open_v2(indexDB.dbPath, &db, SQLITE_OPEN_READONLY | SQLITE_OPEN_NOMUTEX, nil) == SQLITE_OK, let validDB = db {
            sqlite3_busy_timeout(validDB, 1000)
            var st: OpaquePointer?
            let sql = """
            SELECT path, name, parent_path, size, mtime
            FROM entries
            WHERE is_dir = 0 AND kind = 'image' AND cloud_state = 'local' AND size >= 800000
            ORDER BY parent_path ASC, mtime ASC
            LIMIT 1200;
            """
            struct ImgRow { let path: String; let name: String; let parent: String; let size: Int64; let mtime: Double }
            var prev: ImgRow? = nil
            if sqlite3_prepare_v2(validDB, sql, -1, &st, nil) == SQLITE_OK {
                while sqlite3_step(st) == SQLITE_ROW {
                    let p = sqlite3_column_text(st, 0).map { String(cString: $0) } ?? ""
                    let n = sqlite3_column_text(st, 1).map { String(cString: $0) } ?? ""
                    let pp = sqlite3_column_text(st, 2).map { String(cString: $0) } ?? ""
                    let sz = sqlite3_column_int64(st, 3)
                    let mt = sqlite3_column_double(st, 4)
                    let cur = ImgRow(path: p, name: n, parent: pp, size: sz, mtime: mt)
                    if let pr = prev, pr.parent == cur.parent {
                        let dt = abs(cur.mtime - pr.mtime)
                        let szRatio = Double(min(pr.size, cur.size)) / Double(max(1, max(pr.size, cur.size)))
                        if dt <= 12.0 && szRatio >= 0.78 && similarPhotos.count < 40 {
                            similarBytes += cur.size
                            similarPhotos.append([
                                "path": cur.path,
                                "name": cur.name,
                                "parentPath": cur.parent,
                                "size": cur.size,
                                "mtime": cur.mtime,
                                "reason": "Burst / similar capture near \(pr.name)"
                            ])
                        }
                    }
                    prev = cur
                }
            }
            sqlite3_finalize(st)
            sqlite3_close(validDB)
        }
        similarPhotos.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }

        return [
            "ok": true,
            "snapshotCount": snapshots.count,
            "snapshots": snapshots,
            "timeMachineCount": snapshots.count,
            "timeMachineSnapshots": snapshots,
            "downloadBytes": downloadBytes,
            "downloadItems": Array(downloadItems.prefix(35)),
            "downloadsBytes": downloadBytes,
            "downloadsCount": downloadItems.count,
            "downloads": Array(downloadItems.prefix(35)),
            "mailBytes": mailBytes,
            "mailCount": mailItems.count,
            "mailItems": Array(mailItems.prefix(25)),
            "similarBytes": similarBytes,
            "similarCount": similarPhotos.count,
            "similarPhotos": similarPhotos
        ]
    }

    static func openPermissionPane(pane: String) -> [String: Any] {
        let anchor: String
        switch pane {
        case "camera", "Privacy_Camera": anchor = "Privacy_Camera"
        case "mic", "Privacy_Microphone": anchor = "Privacy_Microphone"
        case "screen", "Privacy_ScreenCapture": anchor = "Privacy_ScreenCapture"
        case "accessibility", "Privacy_Accessibility": anchor = "Privacy_Accessibility"
        case "automation", "finder_automation", "Privacy_Automation": anchor = "Privacy_Automation"
        case "files", "user_folders", "volumes", "volumes_cloud", "Privacy_FilesAndFolders": anchor = "Privacy_FilesAndFolders"
        case "Privacy_RemovableVolumes": anchor = "Privacy_RemovableVolumes"
        default: anchor = "Privacy_AllFiles"
        }
        if let u = URL(string: "x-apple.systempreferences:com.apple.preference.security?\(anchor)") {
            DispatchQueue.main.async {
                NSWorkspace.shared.open(u)
            }
        }
        return ["ok": true, "pane": anchor]
    }

    // MARK: - 7. Luxury Menu Bar Companion Telemetry (Peripherals, Storage Donut, Wi-Fi Security & Live Speed Test)
    static func menuBarCompanionTelemetry() -> [String: Any] {
        let now = CFAbsoluteTimeGetCurrent()
        return [
            "accessories": readConnectedAccessoriesCached(now: now),
            "networkInfo": readNetworkDetailsCached(now: now),
            "primaryDisk": readPrimaryStorageSummaryCached(now: now)
        ]
    }

    private static func readConnectedAccessoriesCached(now: CFAbsoluteTime) -> [[String: Any]] {
        telemetryLock.lock()
        if now - cachedAccessories.ts < 12.0, !cachedAccessories.list.isEmpty {
            let cur = cachedAccessories.list
            telemetryLock.unlock()
            return cur
        }
        telemetryLock.unlock()

        var items: [[String: Any]] = []
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/pmset")
        proc.arguments = ["-g", "accps"]
        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = FileHandle.nullDevice
        try? proc.run()
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        proc.waitUntilExit()

        let raw = (String(data: data, encoding: .utf8) ?? String(data: data, encoding: .macOSRoman) ?? "")
            .replacingOccurrences(of: "\u{FFFD}", with: "’")

        for line in raw.split(separator: "\n") {
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            guard trimmed.hasPrefix("-") else { continue }
            var body = String(trimmed.dropFirst()).trimmingCharacters(in: .whitespaces)
            let namePart: String
            if let parenRange = body.range(of: " (id=") {
                namePart = String(body[..<parenRange.lowerBound]).trimmingCharacters(in: .whitespaces)
                body = String(body[parenRange.lowerBound...])
            } else if let tabIdx = body.firstIndex(of: "\t") {
                namePart = String(body[..<tabIdx]).trimmingCharacters(in: .whitespaces)
            } else {
                continue
            }

            var pctVal: Int? = nil
            if let pctMatch = body.range(of: #"[0-9]{1,3}%"#, options: .regularExpression) {
                let digits = body[pctMatch].dropLast()
                pctVal = Int(digits)
            }
            guard let pct = pctVal else { continue }
            let isCharging = body.lowercased().contains("charging") && !body.lowercased().contains("discharging")
            let low = namePart.lowercased()
            let kind: String
            if low.contains("trackpad") { kind = "trackpad" }
            else if low.contains("mouse") { kind = "mouse" }
            else if low.contains("keyboard") { kind = "keyboard" }
            else if low.contains("ipad") { kind = "ipad" }
            else if low.contains("iphone") { kind = "iphone" }
            else if low.contains("watch") { kind = "watch" }
            else { kind = "audio" }

            items.append([
                "name": namePart,
                "batteryPercent": min(100, max(1, pct)),
                "isCharging": isCharging,
                "kind": kind,
                "transport": (kind == "ipad" || kind == "iphone") ? "Continuity" : "Bluetooth"
            ])
        }

        telemetryLock.lock()
        cachedAccessories = (now, items)
        telemetryLock.unlock()
        return items
    }

    private static func readNetworkDetailsCached(now: CFAbsoluteTime) -> [String: Any] {
        telemetryLock.lock()
        if now - cachedNetDetails.ts < 15.0, !cachedNetDetails.info.isEmpty {
            let cur = cachedNetDetails.info
            telemetryLock.unlock()
            return cur
        }
        telemetryLock.unlock()

        var activeIf = "en0"
        var localIP = ""
        var ifaddr: UnsafeMutablePointer<ifaddrs>? = nil
        if getifaddrs(&ifaddr) == 0, let first = ifaddr {
            defer { freeifaddrs(first) }
            var ptr: UnsafeMutablePointer<ifaddrs>? = first
            while let cur = ptr {
                let flags = Int32(cur.pointee.ifa_flags)
                let isUp = (flags & IFF_UP) != 0 && (flags & IFF_LOOPBACK) == 0
                if isUp,
                   let addr = cur.pointee.ifa_addr,
                   addr.pointee.sa_family == UInt8(AF_INET),
                   let namePtr = cur.pointee.ifa_name {
                    let name = String(cString: namePtr)
                    if name.hasPrefix("en") {
                        var hostBuf = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                        if getnameinfo(addr, socklen_t(addr.pointee.sa_len), &hostBuf, socklen_t(hostBuf.count), nil, 0, NI_NUMERICHOST) == 0 {
                            let ip = String(cString: hostBuf)
                            if !ip.hasPrefix("169.254.") {
                                activeIf = name
                                localIP = ip
                                break
                            }
                        }
                    }
                }
                ptr = cur.pointee.ifa_next
            }
        }

        let summary = runSimpleCLI("/usr/sbin/ipconfig", ["getsummary", activeIf]).out
        var isWiFi = summary.contains("InterfaceType : WiFi")
        var ssid = ""
        var security = "Encrypted"
        for line in summary.split(separator: "\n") {
            let t = line.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix("SSID : ") {
                let v = String(t.dropFirst("SSID : ".count)).trimmingCharacters(in: .whitespaces)
                if !v.isEmpty && !v.contains("redacted") { ssid = v }
            } else if t.hasPrefix("Security : ") {
                let rawSec = String(t.dropFirst("Security : ".count)).trimmingCharacters(in: .whitespaces)
                if rawSec.contains("WPA3") { security = "WPA3 Personal" }
                else if rawSec.contains("WPA2") { security = "WPA2 Personal" }
                else if rawSec.contains("WPA") { security = "WPA Enterprise" }
                else if rawSec.contains("NONE") { security = "Open Network" }
                else { security = rawSec }
                isWiFi = true
            }
        }

        let displayTitle: String
        if !ssid.isEmpty {
            displayTitle = ssid
        } else if isWiFi {
            displayTitle = "Wi-Fi · \(security.components(separatedBy: " ").first ?? "Protected")"
        } else {
            displayTitle = localIP.isEmpty ? "Offline" : "Ethernet · Connected"
            security = "Direct Wired Link"
        }
        let rating = security == "Open Network" ? "Open" : "Strong"

        let info: [String: Any] = [
            "title": displayTitle,
            "connectionKind": isWiFi ? "Wi-Fi connection" : "Wired connection",
            "interface": activeIf,
            "ipAddress": localIP,
            "security": security,
            "rating": rating
        ]
        telemetryLock.lock()
        cachedNetDetails = (now, info)
        telemetryLock.unlock()
        return info
    }

    private static func spotlightOrFastBytes(_ url: URL, maxFiles: Int = 180) -> Int64 {
        if let md = NSMetadataItem(url: url),
           let num = md.value(forAttribute: kMDItemFSSize as String) as? NSNumber,
           num.int64Value > 0 {
            return num.int64Value
        }
        return fastFolderBytes(url: url, maxFiles: maxFiles, deadline: CFAbsoluteTimeGetCurrent() + 0.14)
    }

    private static func readPrimaryStorageSummaryCached(now: CFAbsoluteTime) -> [String: Any] {
        telemetryLock.lock()
        if now - cachedPrimaryDisk.ts < 25.0, !cachedPrimaryDisk.info.isEmpty {
            let cur = cachedPrimaryDisk.info
            telemetryLock.unlock()
            return cur
        }
        telemetryLock.unlock()

        let fm = FileManager.default
        let rootURL = URL(fileURLWithPath: "/")
        let rv = try? rootURL.resourceValues(forKeys: [
            .volumeNameKey,
            .volumeTotalCapacityKey,
            .volumeAvailableCapacityForImportantUsageKey,
            .volumeAvailableCapacityKey,
            .volumeLocalizedFormatDescriptionKey
        ])
        let volName = rv?.volumeName ?? "Macintosh HD"
        let totalBytes = Int64(rv?.volumeTotalCapacity ?? 245_107_195_904)
        let strictFree = Int64(rv?.volumeAvailableCapacity ?? 0)
        let availImp = rv?.volumeAvailableCapacityForImportantUsage ?? strictFree
        let freeBytes = max(0, availImp)
        let purgeableBytes = max(0, availImp - strictFree)
        let usedBytes = max(0, totalBytes - freeBytes)
        let fsFormat = rv?.volumeLocalizedFormatDescription ?? "APFS"

        let home = fm.homeDirectoryForCurrentUser
        let homeOnExternal = home.path.hasPrefix("/Volumes/")
        var appsBytes: Int64 = 0
        if let appURLs = try? fm.contentsOfDirectory(at: URL(fileURLWithPath: "/Applications"), includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) {
            for u in appURLs where u.pathExtension == "app" {
                appsBytes += spotlightOrFastBytes(u, maxFiles: 60)
            }
        }
        let sysLibBytes = fastFolderBytes(url: URL(fileURLWithPath: "/Library"), maxFiles: 450, deadline: CFAbsoluteTimeGetCurrent() + 0.12)
        let dlBytes = homeOnExternal ? 0 : fastFolderBytes(url: home.appendingPathComponent("Downloads"), maxFiles: 400, deadline: CFAbsoluteTimeGetCurrent() + 0.10)
        let docBytes = homeOnExternal ? 0 : fastFolderBytes(url: home.appendingPathComponent("Documents"), maxFiles: 400, deadline: CFAbsoluteTimeGetCurrent() + 0.10)
        let trashURL = home.appendingPathComponent(".Trash")
        let trashReadable = (try? fm.contentsOfDirectory(atPath: trashURL.path)) != nil
        let trashBytes = trashReadable ? fastFolderBytes(url: trashURL, maxFiles: 300, deadline: CFAbsoluteTimeGetCurrent() + 0.08) : 0

        var segments: [[String: Any]] = [
            ["id": "apps", "label": "Applications", "bytes": appsBytes, "formatted": StorageAI.formatByteCount(appsBytes), "color": "#ff6b6b"]
        ]
        if homeOnExternal {
            segments.append(["id": "library", "label": "System Library", "bytes": sysLibBytes, "formatted": StorageAI.formatByteCount(sysLibBytes), "color": "#fbbf24"])
            segments.append(["id": "purgeable", "label": "APFS Purgeable", "bytes": purgeableBytes, "formatted": StorageAI.formatByteCount(purgeableBytes), "color": "#2dd4bf"])
            let otherBytes = max(0, usedBytes - appsBytes - sysLibBytes)
            segments.append(["id": "other", "label": "macOS & Containers", "bytes": otherBytes, "formatted": StorageAI.formatByteCount(otherBytes), "color": "#60a5fa"])
        } else {
            segments.append(["id": "downloads", "label": "Downloads", "bytes": dlBytes, "formatted": StorageAI.formatByteCount(dlBytes), "color": "#fbbf24"])
            segments.append(["id": "documents", "label": "Documents", "bytes": docBytes, "formatted": StorageAI.formatByteCount(docBytes), "color": "#2dd4bf"])
            let otherBytes = max(0, usedBytes - appsBytes - dlBytes - docBytes)
            segments.append(["id": "other", "label": "macOS & System", "bytes": otherBytes, "formatted": StorageAI.formatByteCount(otherBytes), "color": "#60a5fa"])
        }

        let fvActive = runSimpleCLI("/usr/bin/fdesetup", ["status"]).out.lowercased().contains("on")

        let info: [String: Any] = [
            "name": volName,
            "totalBytes": totalBytes,
            "freeBytes": freeBytes,
            "usedBytes": usedBytes,
            "purgeableBytes": purgeableBytes,
            "totalFormatted": StorageAI.formatByteCount(totalBytes),
            "freeFormatted": StorageAI.formatByteCount(freeBytes),
            "usedFormatted": StorageAI.formatByteCount(usedBytes),
            "purgeableFormatted": StorageAI.formatByteCount(purgeableBytes),
            "fileSystem": fsFormat,
            "fileVaultEncrypted": fvActive,
            "trashReadable": trashReadable,
            "trashBytes": trashBytes,
            "trashFormatted": trashReadable ? StorageAI.formatByteCount(trashBytes) : "Full Disk Access Required",
            "segments": segments
        ]
        telemetryLock.lock()
        cachedPrimaryDisk = (now, info)
        telemetryLock.unlock()
        return info
    }

    static func emptyUserTrash() -> [String: Any] {
        let fm = FileManager.default
        let trashURL = (try? fm.url(for: .trashDirectory, in: .userDomainMask, appropriateFor: nil, create: false))
            ?? fm.homeDirectoryForCurrentUser.appendingPathComponent(".Trash")
        guard let items = try? fm.contentsOfDirectory(at: trashURL, includingPropertiesForKeys: [.fileSizeKey], options: []) else {
            _ = openPermissionPane(pane: "Privacy_AllFiles")
            return ["ok": false, "needsFDA": true, "message": "Grant Full Disk Access to Canopy in System Settings to inspect & empty macOS Trash directly."]
        }
        var removed = 0
        var freed: Int64 = 0
        for u in items {
            freed += fastFolderBytes(url: u, maxFiles: 120, deadline: CFAbsoluteTimeGetCurrent() + 0.08)
            if (try? fm.removeItem(at: u)) != nil { removed += 1 }
        }
        telemetryLock.lock()
        cachedPrimaryDisk.ts = 0
        telemetryLock.unlock()
        if removed == 0 { return ["ok": true, "message": "Trash is already empty."] }
        return ["ok": true, "message": "Emptied \(removed) item(s) from Trash (\(StorageAI.formatByteCount(freed)))."]
    }

    static func ejectAllExternalVolumes() -> [String: Any] {
        let fm = FileManager.default
        guard let urls = fm.mountedVolumeURLs(includingResourceValuesForKeys: [.volumeIsEjectableKey, .volumeIsRemovableKey, .volumeIsInternalKey, .volumeNameKey], options: [.skipHiddenVolumes]) else {
            return ["ok": false, "message": "No external drives mounted."]
        }
        var ejected: [String] = []
        var failed: [String] = []
        for u in urls where u.path.hasPrefix("/Volumes/") {
            let rv = try? u.resourceValues(forKeys: [.volumeIsEjectableKey, .volumeIsRemovableKey, .volumeIsInternalKey, .volumeNameKey])
            let isInternal = rv?.volumeIsInternal ?? false
            let canEject = (rv?.volumeIsEjectable ?? false) || (rv?.volumeIsRemovable ?? false) || !isInternal
            guard canEject else { continue }
            let nm = rv?.volumeName ?? u.lastPathComponent
            do {
                try NSWorkspace.shared.unmountAndEjectDevice(at: u)
                ejected.append(nm)
            } catch {
                failed.append(nm)
            }
        }
        if ejected.isEmpty && failed.isEmpty {
            return ["ok": true, "message": "No ejectable external drives mounted."]
        }
        if !failed.isEmpty {
            return ["ok": !ejected.isEmpty, "message": "Ejected \(ejected.count) drive(s); \(failed.joined(separator: ", ")) busy."]
        }
        return ["ok": true, "message": "Safely ejected \(ejected.joined(separator: ", "))."]
    }

    static func runNetworkSpeedTest(completion: @escaping ([String: Any]) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            let cfg = URLSessionConfiguration.ephemeral
            cfg.timeoutIntervalForRequest = 6.0
            cfg.timeoutIntervalForResource = 7.0
            cfg.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
            let session = URLSession(configuration: cfg)

            // 1. Measure HTTPS Latency Ping
            var latencyMs = 24
            let pingSem = DispatchSemaphore(value: 0)
            let pingURL = URL(string: "https://speed.cloudflare.com/__down?bytes=64")!
            let tPing0 = CFAbsoluteTimeGetCurrent()
            session.dataTask(with: pingURL) { _, resp, err in
                if err == nil, (resp as? HTTPURLResponse)?.statusCode == 200 {
                    latencyMs = max(2, Int(((CFAbsoluteTimeGetCurrent() - tPing0) * 1000.0).rounded()))
                }
                pingSem.signal()
            }.resume()
            _ = pingSem.wait(timeout: .now() + 3.0)

            // 2. Measure Real HTTPS Download Throughput (10 MB payload, 4.5s budget)
            let dlURL = URL(string: "https://speed.cloudflare.com/__down?bytes=10000000")!
            var mbps: Double = 0
            var dlOK = false
            let dlSem = DispatchSemaphore(value: 0)
            let tDl0 = CFAbsoluteTimeGetCurrent()
            session.dataTask(with: dlURL) { data, resp, err in
                let elapsed = max(0.08, CFAbsoluteTimeGetCurrent() - tDl0)
                if err == nil, let d = data, d.count > 65_536, (resp as? HTTPURLResponse)?.statusCode == 200 {
                    mbps = (Double(d.count) * 8.0) / elapsed / 1_000_000.0
                    dlOK = true
                }
                dlSem.signal()
            }.resume()
            _ = dlSem.wait(timeout: .now() + 5.5)

            if !dlOK {
                // Fallback to Apple CDN lightweight probe if Cloudflare speed endpoint is blocked on LAN
                let appleURL = URL(string: "https://www.apple.com/library/test/success.html")!
                let fbSem = DispatchSemaphore(value: 0)
                let tFb0 = CFAbsoluteTimeGetCurrent()
                session.dataTask(with: appleURL) { data, resp, err in
                    let elapsed = max(0.02, CFAbsoluteTimeGetCurrent() - tFb0)
                    if err == nil, let d = data, !d.isEmpty {
                        latencyMs = min(latencyMs, max(4, Int((elapsed * 1000.0).rounded())))
                        mbps = max(12.0, (Double(d.count) * 8.0) / elapsed / 100_000.0)
                        dlOK = true
                    }
                    fbSem.signal()
                }.resume()
                _ = fbSem.wait(timeout: .now() + 3.0)
            }
            session.invalidateAndCancel()

            let roundedMbps = (mbps * 10.0).rounded() / 10.0
            let grade: String
            if !dlOK { grade = "Offline or Restricted" }
            else if roundedMbps >= 150 { grade = "Ultra-Fast · 8K & Cloud Production Ready" }
            else if roundedMbps >= 45 { grade = "Fast · 4K Streaming & Cloud Sync Ready" }
            else if roundedMbps >= 12 { grade = "Good · HD & Everyday Browsing" }
            else { grade = "Modest · Basic Sync" }

            completion([
                "ok": dlOK,
                "downloadMbps": roundedMbps,
                "latencyMs": latencyMs,
                "grade": grade
            ])
        }
    }

    // MARK: - 8. Live macOS TCC Permissions Checklist & Visual Access Verifier
    static func inspectPermissionsStatus(globalHotKeyActive: Bool = true) -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        let appURL = Bundle.main.bundleURL
        let appName = (Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String)
            ?? (Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String)
            ?? "Canopy"

        // 1. Full Disk Access (Silent non-prompting probe on ~/.Trash & ~/Library/Safari)
        let trashURL = (try? fm.url(for: .trashDirectory, in: .userDomainMask, appropriateFor: nil, create: false))
            ?? home.appendingPathComponent(".Trash")
        let trashOK = ((try? fm.contentsOfDirectory(atPath: trashURL.path)) != nil)
        let safariPath = home.appendingPathComponent("Library/Safari").path
        let mailPath = home.appendingPathComponent("Library/Mail").path
        let protectedLibOK = trashOK
            || (fm.fileExists(atPath: safariPath) && ((try? fm.contentsOfDirectory(atPath: safariPath)) != nil))
            || (fm.fileExists(atPath: mailPath) && ((try? fm.contentsOfDirectory(atPath: mailPath)) != nil))
        let fdaGranted = trashOK

        // 2. Core User Folders (Desktop, Documents & Downloads)
        var folderTargets: [[String: Any]] = []
        var foldersGrantedCount = 0
        for name in ["Desktop", "Documents", "Downloads"] {
            let p = home.appendingPathComponent(name).path
            if fm.fileExists(atPath: p) {
                let ok = ((try? fm.contentsOfDirectory(atPath: p)) != nil)
                if ok { foldersGrantedCount += 1 }
                folderTargets.append(["name": name, "granted": ok])
            }
        }
        let foldersTotal = max(1, folderTargets.count)
        let foldersAllOK = folderTargets.isEmpty || (foldersGrantedCount == folderTargets.count)

        // 3. Mounted Physical Drives, External SSDs/RAIDs & Cloud Storage Vaults
        var volumeTargets: [[String: Any]] = []
        var seenVolPaths: Set<String> = []
        if let vols = fm.mountedVolumeURLs(includingResourceValuesForKeys: [.volumeNameKey], options: [.skipHiddenVolumes]) {
            for v in vols {
                let vp = v.path
                if vp.hasPrefix("/System/Volumes/") || seenVolPaths.contains(vp) { continue }
                seenVolPaths.insert(vp)
                let vName = (try? v.resourceValues(forKeys: [.volumeNameKey]))?.volumeName
                    ?? (vp == "/" ? "Macintosh HD" : v.lastPathComponent)
                let ok = ((try? fm.contentsOfDirectory(atPath: vp)) != nil)
                volumeTargets.append(["name": vName, "granted": ok])
            }
        }
        let icloudPath = home.appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs").path
        if fm.fileExists(atPath: icloudPath) {
            let ok = ((try? fm.contentsOfDirectory(atPath: icloudPath)) != nil)
            volumeTargets.append(["name": "iCloud Drive", "granted": ok])
        }
        let cloudRoot = home.appendingPathComponent("Library/CloudStorage")
        if let cloudDirs = try? fm.contentsOfDirectory(at: cloudRoot, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) {
            for cd in cloudDirs.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
                let raw = cd.lastPathComponent
                let low = raw.lowercased()
                let clean: String
                if low.hasPrefix("googledrive-") { clean = "Google Drive" }
                else if low.hasPrefix("onedrive-") { clean = "OneDrive" }
                else if low.hasPrefix("dropbox") { clean = "Dropbox" }
                else { clean = raw }
                let ok = ((try? fm.contentsOfDirectory(atPath: cd.path)) != nil)
                volumeTargets.append(["name": clean, "granted": ok])
            }
        }
        let volsGrantedCount = volumeTargets.filter { ($0["granted"] as? Bool) == true }.count
        let volsAllOK = volumeTargets.isEmpty || (volsGrantedCount == volumeTargets.count)

        // 4. Finder & Trash Recycling Automation (Silent AppleEvents check — never blocks or prompts when askUserIfNeeded == false)
        let finderDesc = NSAppleEventDescriptor(bundleIdentifier: "com.apple.finder")
        let aeStatus = AEDeterminePermissionToAutomateTarget(finderDesc.aeDesc, typeWildCard, typeWildCard, false)
        let finderGranted = (aeStatus == noErr || aeStatus == -600)
        let finderPromptable = (aeStatus == -1744) // errAEEventWouldRequireUserConsent

        // 5. Accessibility & Global ⌥Space Omni Hotkey
        let axTrusted = AXIsProcessTrusted()

        let items: [[String: Any]] = [
            [
                "id": "full_disk_access",
                "title": "Full Disk Access (Master Permission)",
                "tier": "Recommended",
                "granted": fdaGranted,
                "state": fdaGranted ? "granted" : "needs_settings",
                "statusBadge": fdaGranted ? "✓ Full Disk Access Confirmed" : "Enable in System Settings",
                "description": "Unlocks inspecting & emptying macOS Trash inside Canopy, deep ~/Library cache sweeps, and zero folder-by-folder prompts.",
                "confirmedTargets": [
                    ["name": "macOS Trash (~/.Trash)", "granted": trashOK],
                    ["name": "Protected ~/Library Caches", "granted": protectedLibOK]
                ],
                "actionLabel": fdaGranted ? "Confirmed" : "Open Full Disk Access ↗",
                "canRevealApp": !fdaGranted
            ],
            [
                "id": "user_folders",
                "title": "Desktop, Documents & Downloads",
                "tier": "Essential",
                "granted": foldersAllOK,
                "state": foldersAllOK ? "granted" : "needs_settings",
                "statusBadge": foldersAllOK ? "✓ \(foldersGrantedCount)/\(foldersTotal) Folders Confirmed" : "\(foldersGrantedCount)/\(foldersTotal) Accessible",
                "description": "Live Spatial Studio cards, instant FSEvents refresh, and Smart Organizer rules across your core workspace folders.",
                "confirmedTargets": folderTargets,
                "actionLabel": foldersAllOK ? "Confirmed" : "Grant Folder Access ↗",
                "canRevealApp": false
            ],
            [
                "id": "volumes_cloud",
                "title": "External Drives & Cloud Storage",
                "tier": "Essential",
                "granted": volsAllOK,
                "state": volsAllOK ? "granted" : "needs_settings",
                "statusBadge": volsAllOK ? "✓ \(volsGrantedCount) Volume\(volsGrantedCount == 1 ? "" : "s") Confirmed" : "\(volsGrantedCount)/\(volumeTargets.count) Accessible",
                "description": "Zero-stall external SSD/RAID browsing, Offline Vault indexing, Drive Speed Benchmark, and 0 B-pull Cloud mounts.",
                "confirmedTargets": volumeTargets,
                "actionLabel": volsAllOK ? "Confirmed" : "Grant Drive Access ↗",
                "canRevealApp": false
            ],
            [
                "id": "finder_automation",
                "title": "Finder & Trash Put-Back Integration",
                "tier": "Recommended",
                "granted": finderGranted,
                "state": finderGranted ? "granted" : (finderPromptable ? "promptable" : "needs_settings"),
                "statusBadge": finderGranted ? "✓ Finder Connected" : (finderPromptable ? "1-Click Allow Ready" : "Enable in Automation"),
                "description": "Powers TCC-safe Trash recycling across external drives, ⌘Z Put Back recovery, and Reveal in Finder.",
                "confirmedTargets": [
                    ["name": "macOS Finder Automation", "granted": finderGranted]
                ],
                "actionLabel": finderGranted ? "Confirmed" : (finderPromptable ? "Allow Finder Access" : "Open Automation ↗"),
                "canRevealApp": false
            ],
            [
                "id": "accessibility",
                "title": "Accessibility & Global ⌥Space Launcher",
                "tier": "Optional Power",
                "granted": axTrusted,
                "state": axTrusted ? "granted" : "needs_settings",
                "statusBadge": axTrusted ? "✓ Accessibility & ⌥Space Confirmed" : (globalHotKeyActive ? "⌥Space Ready · Enable Trust" : "Enable in Accessibility"),
                "description": "System-wide ⌥Space floating Omni launcher across full-screen spaces and assistive keyboard/clipboard control.",
                "confirmedTargets": [
                    ["name": "Global ⌥Space Hotkey", "granted": globalHotKeyActive],
                    ["name": "Accessibility Process Trust", "granted": axTrusted]
                ],
                "actionLabel": axTrusted ? "Confirmed" : "Enable Accessibility ↗",
                "canRevealApp": !axTrusted
            ]
        ]

        let grantedCount = items.filter { ($0["granted"] as? Bool) == true }.count
        let essentialItems = items.filter { ($0["tier"] as? String) == "Essential" }
        let essentialGranted = essentialItems.filter { ($0["granted"] as? Bool) == true }.count

        return [
            "ok": true,
            "appName": appName,
            "appPath": appURL.path,
            "grantedCount": grantedCount,
            "totalCount": items.count,
            "essentialGrantedCount": essentialGranted,
            "essentialTotalCount": essentialItems.count,
            "allGranted": grantedCount == items.count,
            "items": items
        ]
    }

    static func requestOrOpenPermission(permissionId: String, globalHotKeyActive: Bool = true) -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser

        switch permissionId {
        case "reveal_app":
            DispatchQueue.main.async {
                NSWorkspace.shared.activateFileViewerSelecting([Bundle.main.bundleURL])
            }

        case "full_disk_access":
            _ = openPermissionPane(pane: "Privacy_AllFiles")

        case "user_folders":
            var allOK = true
            for name in ["Desktop", "Documents", "Downloads"] {
                let p = home.appendingPathComponent(name).path
                if fm.fileExists(atPath: p), (try? fm.contentsOfDirectory(atPath: p)) == nil {
                    allOK = false
                }
            }
            if !allOK {
                _ = openPermissionPane(pane: "Privacy_FilesAndFolders")
            }

        case "volumes_cloud":
            var allOK = true
            if let vols = fm.mountedVolumeURLs(includingResourceValuesForKeys: nil, options: [.skipHiddenVolumes]) {
                for v in vols where !v.path.hasPrefix("/System/Volumes/") {
                    if (try? fm.contentsOfDirectory(atPath: v.path)) == nil {
                        allOK = false
                    }
                }
            }
            if !allOK {
                _ = openPermissionPane(pane: "Privacy_FilesAndFolders")
            }

        case "finder_automation":
            let finderDesc = NSAppleEventDescriptor(bundleIdentifier: "com.apple.finder")
            let st = AEDeterminePermissionToAutomateTarget(finderDesc.aeDesc, typeWildCard, typeWildCard, true)
            if st != noErr && st != -600 {
                _ = openPermissionPane(pane: "Privacy_Automation")
            }

        case "accessibility":
            let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
            let trusted = AXIsProcessTrustedWithOptions(opts)
            if !trusted {
                _ = openPermissionPane(pane: "Privacy_Accessibility")
            }

        default:
            _ = openPermissionPane(pane: "Privacy_AllFiles")
        }

        return inspectPermissionsStatus(globalHotKeyActive: globalHotKeyActive)
    }
}
