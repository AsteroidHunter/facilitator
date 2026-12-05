// the windows one process has on the screen right now, from the Mac's own window list
// (CoreGraphics, the list the window server keeps): one json line, an array with a
// number, a layer, an alpha and a frame for each. reading it needs no permission, since
// no window title is read. argument: the process id
import CoreGraphics
import Foundation

guard CommandLine.arguments.count == 2, let pid = Int(CommandLine.arguments[1]) else {
    FileHandle.standardError.write(Data("usage: onscreen-windows.swift PID\n".utf8))
    exit(2)
}
guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] else {
    FileHandle.standardError.write(Data("the window list could not be read\n".utf8))
    exit(3)
}
var rows: [[String: Any]] = []
for window in list {
    guard let owner = window[kCGWindowOwnerPID as String] as? Int, owner == pid else { continue }
    let bounds = window[kCGWindowBounds as String] as? [String: Any] ?? [:]
    rows.append([
        "number": window[kCGWindowNumber as String] as? Int ?? -1,
        "layer": window[kCGWindowLayer as String] as? Int ?? -1,
        "alpha": window[kCGWindowAlpha as String] as? Double ?? -1,
        "x": bounds["X"] as? Double ?? -1, "y": bounds["Y"] as? Double ?? -1,
        "w": bounds["Width"] as? Double ?? -1, "h": bounds["Height"] as? Double ?? -1,
    ])
}
let data = try JSONSerialization.data(withJSONObject: rows, options: [.sortedKeys])
print(String(data: data, encoding: .utf8)!)
