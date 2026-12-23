// Read each PNG with macOS Vision and print JSON lines: file, then every word's box (top-left origin, 0-1).
// Run: swiftc -O tools/ocr.swift -o out/ocr && out/ocr out/printed/*.png
import Foundation
import Vision
import AppKit

for path in CommandLine.arguments.dropFirst() {
    guard let image = NSImage(contentsOfFile: path),
          let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        FileHandle.standardError.write("cannot read \(path)\n".data(using: .utf8)!)
        exit(1)
    }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false  // digits: a language model would only "fix" them
    request.recognitionLanguages = ["en-US"]
    request.minimumTextHeight = 0
    try VNImageRequestHandler(cgImage: cg).perform([request])
    var boxes: [[String: Any]] = []
    for r in request.results ?? [] {
        guard let t = r.topCandidates(1).first else { continue }
        // one box per word: a line can span blank cells, so a word's place can't be guessed from it
        for word in t.string.split(separator: " ") {
            guard let b = try? t.boundingBox(for: word.startIndex..<word.endIndex)?.boundingBox else { continue }
            boxes.append(["text": String(word), "conf": t.confidence, "x": b.midX, "y": 1 - b.midY, "w": b.width])
        }
    }
    let name = URL(fileURLWithPath: path).deletingPathExtension().lastPathComponent
    let line = try JSONSerialization.data(withJSONObject: ["route": name, "boxes": boxes], options: [.sortedKeys])
    print(String(data: line, encoding: .utf8)!)
}
