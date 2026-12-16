import { mount } from "nsh";
import { isAvailable, Window } from "nsh/desktop";
import { DroneApp } from "./DroneApp";
import { PAGE } from "./src/theme/page";

export function App() {
  if (isAvailable) {
    return (
      <Window
        id="main"
        title="Drone"
        titleBar={{ style: "hidden", height: PAGE.titleBarHeight }}
        defaultSize={{ width: 1360, height: 860 }}
        defaultPosition="center"
        minSize={{ width: 760, height: 540 }}
        closeOnPress={false}
      >
        {DroneApp()}
      </Window>
    );
  }
  return DroneApp();
}

mount(App);
