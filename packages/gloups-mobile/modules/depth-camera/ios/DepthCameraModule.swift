import ExpoModulesCore

public class DepthCameraModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DepthCamera")

    View(DepthCameraView.self) {
      Events("onBarcode", "onDistance")

      AsyncFunction("takePicture") { (view: DepthCameraView, promise: Promise) in
        view.takePicture(promise)
      }
    }
  }
}
