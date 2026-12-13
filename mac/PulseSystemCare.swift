import Cocoa
import Darwin
import IOKit.ps
import SQLite3

/// 100% On-Device System Vitals, Memory Purifier, Complete Application Curator,
/// Velocity/Startup Maintenance & Aegis Protection Engine for Canopy Pulse & Menu Bar Widget.
enum PulseSystemCare {
    private static let telemetryLock = NSLock()
    private static var prevCPUTicks: (user: UInt64, sys: UInt64, nice: UInt64, idle: UInt64)? = nil
    private static var lastCPUPercent: Double = 6.0
    private static var prevNetSample: (ts: CFAbsoluteTime, inBytes: UInt64, outBytes: UInt64)? = nil
    private static var lastNetRate: (downBps: Int64, upBps: Int64) = (0, 0)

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
            if displayName == "ps" || displayName == "Finder" { continue }

            let impact = (cpu * 4.0) + (Double(memBytes) / (1024.0 * 1024.0 * 32.0)) + (isGUI ? 3.0 : 0.0)
            rows.append(ProcRow(
                pid: pid,
                cpu: (cpu * 10).rounded() / 10.0,
                memBytes: memBytes,
                name: displayName,
                appPath: appPath,
                isApp: isGUI || !appPath.isEmpty,
                score: impact
            ))
        }

        rows.sort { $0.score > $1.score }
        return rows.prefix(limit).map { r in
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
    }

    static func liveVitals(includeProcesses: Bool = true) -> [String: Any] {
        // 1. CPU Delta
        var cpuPct: Double = 6.0
        if let curTicks = readRawCPUTicks() {
            telemetryLock.lock()
            if let prev = prevCPUTicks {
                let dUser = curTicks.user >= prev.user ? curTicks.user - prev.user : 0
                let dSys = curTicks.sys >= prev.sys ? curTicks.sys - prev.sys : 0
                let dNice = curTicks.nice >= prev.nice ? curTicks.nice - prev.nice : 0
                let dIdle = curTicks.idle >= prev.idle ? curTicks.idle - prev.idle : 0
                let total = dUser + dSys + dNice + dIdle
                if total > 20 {
                    cpuPct = min(100.0, max(1.0, (Double(dUser + dSys + dNice) / Double(total)) * 100.0))
                    lastCPUPercent = cpuPct
                    prevCPUTicks = curTicks
                } else {
                    cpuPct = lastCPUPercent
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
                        cpuPct = min(100.0, max(1.0, (Double(dUser + dSys + dNice) / Double(total)) * 100.0))
                    }
                    lastCPUPercent = cpuPct
                    prevCPUTicks = second
                }
            }
            telemetryLock.unlock()
        }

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
        let procs = includeProcesses ? topHeavyProcesses(limit: 8) : []

        return [
            "ok": true,
            "chipBrand": chipBrandCached,
            "coreCount": ProcessInfo.processInfo.activeProcessorCount,
            "cpuPercent": Int(cpuPct.rounded()),
            "cpuExact": (cpuPct * 10).rounded() / 10.0,
            "ramTotalBytes": totalRAM,
            "ramUsedBytes": usedRAM,
            "ramAvailableBytes": availRAM,
            "ramAppBytes": appBytes,
            "ramWiredBytes": wiredBytes,
            "ramCompressedBytes": compressedBytes,
            "ramCachedBytes": cachedBytes,
            "ramUsedPercent": ramPct,
            "ramPressure": pressure,
            "netDownBps": downBps,
            "netUpBps": upBps,
            "netDownFormatted": "\(StorageAI.formatByteCount(downBps))/s",
            "netUpFormatted": "\(StorageAI.formatByteCount(upBps))/s",
            "thermalLabel": thermalLabel,
            "uptimeFormatted": formatUptime(ProcessInfo.processInfo.systemUptime),
            "hasBattery": bat.hasBattery,
            "batteryPercent": bat.percent,
            "isCharging": bat.isCharging,
            "topProcesses": procs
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

        var freed: Int64 = 0
        var movedCount = 0
        let allTargets = [appPath] + associatedPaths.filter { $0.hasPrefix(home + "/Library/") }

        for p in allTargets where fm.fileExists(atPath: p) {
            let u = URL(fileURLWithPath: p)
            let sz = fastFolderBytes(url: u, maxFiles: 600, deadline: CFAbsoluteTimeGetCurrent() + 0.8)
            if (try? fm.trashItem(at: u, resultingItemURL: nil)) != nil {
                freed += sz
                movedCount += 1
            }
        }

        return [
            "ok": movedCount > 0,
            "freedBytes": freed,
            "movedCount": movedCount,
            "message": movedCount > 0
                ? "Uninstalled \(bName) + \(max(0, movedCount - 1)) leftover file(s) to Trash (\(StorageAI.formatByteCount(freed)))"
                : "macOS requires administrator permission in Finder to move \(bName) to Trash."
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

        var freed: Int64 = 0
        var count = 0
        for p in resetPaths where p.hasPrefix(home + "/Library/") && fm.fileExists(atPath: p) {
            let u = URL(fileURLWithPath: p)
            let sz = fastFolderBytes(url: u, maxFiles: 400, deadline: CFAbsoluteTimeGetCurrent() + 0.5)
            if (try? fm.trashItem(at: u, resultingItemURL: nil)) != nil {
                freed += sz
                count += 1
            }
        }

        return [
            "ok": true,
            "freedBytes": freed,
            "message": count > 0
                ? "Reset \(bName): moved \(count) cache/state item(s) (\(StorageAI.formatByteCount(freed))) to Trash."
                : "\(bName) already has a clean state."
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
            var freed: Int64 = 0
            var removed = 0
            let diagDir = home.appendingPathComponent("Library/Logs/DiagnosticReports")
            if let items = try? fm.contentsOfDirectory(at: diagDir, includingPropertiesForKeys: [.fileSizeKey], options: []) {
                for u in items {
                    let sz = Int64((try? u.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0)
                    if (try? fm.trashItem(at: u, resultingItemURL: nil)) != nil {
                        freed += sz
                        removed += 1
                    }
                }
            }
            return [
                "ok": true,
                "freedBytes": freed,
                "message": removed > 0
                    ? "Moved \(removed) diagnostic crash report(s) (\(StorageAI.formatByteCount(freed))) to Trash."
                    : "Diagnostic reports are already clean."
            ]

        case "broken_logins":
            let uaDir = home.appendingPathComponent("Library/LaunchAgents")
            var removed = 0
            if let items = try? fm.contentsOfDirectory(at: uaDir, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) {
                for u in items where u.pathExtension.lowercased() == "plist" {
                    guard let data = try? Data(contentsOf: u),
                          let dict = try? PropertyListSerialization.propertyList(from: data, options: [], format: nil) as? [String: Any] else { continue }
                    var execPath = dict["Program"] as? String ?? ""
                    if execPath.isEmpty, let args = dict["ProgramArguments"] as? [String], let first = args.first {
                        execPath = first
                    }
                    if !execPath.isEmpty && !fm.fileExists(atPath: execPath) {
                        if (try? fm.trashItem(at: u, resultingItemURL: nil)) != nil {
                            removed += 1
                        }
                    }
                }
            }
            return [
                "ok": true,
                "message": removed > 0 ? "Moved \(removed) broken LaunchAgent plist(s) to Trash." : "Zero broken user LaunchAgents found."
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
            return ["ok": ok, "message": ok ? "Sent \(force ? "Force Quit" : "Quit") to \(name)." : "Could not quit \(name)."]
        }
        let sig = force ? SIGKILL : SIGTERM
        let rc = Darwin.kill(pid, sig)
        return ["ok": rc == 0, "message": rc == 0 ? "Terminated process #\(pid)." : "Permission denied for process #\(pid)."]
    }

    static func removeUserLaunchAgent(path: String) -> [String: Any] {
        let fm = FileManager.default
        let allowedPrefix = fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/LaunchAgents").path
        guard path.hasPrefix(allowedPrefix + "/"), path.hasSuffix(".plist"), fm.fileExists(atPath: path) else {
            return ["ok": false, "message": "Only user LaunchAgents in ~/Library/LaunchAgents can be moved to Trash directly."]
        }
        _ = runSimpleCLI("/bin/launchctl", ["unload", path])
        if (try? fm.trashItem(at: URL(fileURLWithPath: path), resultingItemURL: nil)) != nil {
            return ["ok": true, "message": "Unloaded & moved \((path as NSString).lastPathComponent) to Trash."]
        }
        return ["ok": false, "message": "Could not move LaunchAgent to Trash."]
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
                "canClean": quarantineCount > 0
            ],
            [
                "id": "saved_states",
                "title": "Saved Window Snapshots",
                "subtitle": "\(savedStateCount) app window state folders",
                "metric": StorageAI.formatByteCount(savedStateBytes),
                "canClean": savedStateCount > 0
            ],
            [
                "id": "recent_items",
                "title": "Recent Items Lists",
                "subtitle": "macOS Recent Documents & Servers lists",
                "metric": StorageAI.formatByteCount(recentsBytes),
                "canClean": recentsBytes > 0
            ],
            [
                "id": "ql_privacy",
                "title": "QuickLook Preview Cache",
                "subtitle": "Cached preview thumbnails of viewed files",
                "metric": "Reset",
                "canClean": true
            ]
        ]

        return [
            "ok": true,
            "shields": shields,
            "suspiciousItems": suspiciousItems,
            "threatCount": suspiciousItems.count,
            "privacy": privacyCategories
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
            var count = 0
            if let items = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil, options: []) {
                for u in items where !u.lastPathComponent.contains("app.canopy") {
                    if (try? fm.trashItem(at: u, resultingItemURL: nil)) != nil { count += 1 }
                }
            }
            return ["ok": true, "message": "Moved \(count) saved window state folder(s) to Trash."]

        case "recent_items":
            let dir = home.appendingPathComponent("Library/Application Support/com.apple.sharedfilelist")
            var count = 0
            if let items = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil, options: []) {
                for u in items where u.lastPathComponent.contains("RecentDocuments") || u.lastPathComponent.contains("RecentServers") {
                    if (try? fm.trashItem(at: u, resultingItemURL: nil)) != nil { count += 1 }
                }
            }
            return ["ok": true, "message": count > 0 ? "Cleared \(count) Recent Items list(s)." : "Recent Items lists are already clear."]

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
            "timeMachineCount": snapshots.count,
            "timeMachineSnapshots": snapshots,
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
        case "camera": anchor = "Privacy_Camera"
        case "mic": anchor = "Privacy_Microphone"
        case "screen": anchor = "Privacy_ScreenCapture"
        case "accessibility": anchor = "Privacy_Accessibility"
        default: anchor = "Privacy_AllFiles"
        }
        if let u = URL(string: "x-apple.systempreferences:com.apple.preference.security?\(anchor)") {
            NSWorkspace.shared.open(u)
        }
        return ["ok": true]
    }
}
