# Keyboard and Game Pad Control Reference

The simulator supports by default the following mapping of the keyboard and game pads to Roku remote control. Games can also use the mouse, see [Mouse Controls](#mouse-controls) below.

| Keyboard    | Game Pad   | Roku Control | Description                                                           |
|-------------|------------|--------------|-----------------------------------------------------------------------|
| Esc or Del  |     1      |    Back      | Return to the previous screen, some apps will close at the main menu. |
| Home or Shift+Esc|   9   |    Home      | Close the currently loaded app.                                       |
| Arrow Keys  |Joys & D-Pad|    D-Pad     | Directional controls to navigate on menus and control games.          |
| Backspace   |   2 or 4  |    Replay    | Instant replay button.                                                 |
| Enter       |     0      |    OK        | Select button.                                                        |
| Insert or Ctrl+8|   5 or 16   |    Info      | Information/Settings button                                      |
| PageUp or Cmd+⬅️|     6      |    Rewind    | Reverse scan button.                                             |
| PageDown or Cmd+➡️|     7      | Fast Forward | Forward scan button.                                           |
| End         |   3 or 8   |  Play/Pause  | Play/Pause button.                                                    |
| Ctrl+A      |    10      |     A        | A game button.                                                        |
| Ctrl+Z      |    11      |     B        | B game button.                                                        |
| F10         |    17      | Volume Mute  | Button to toggle the simulator audio mute on/off.                     |


<p align="center">
<img src="images/control-reference.png?raw=true"/>
</p>

## Customization

If you want to customize some of the keyboard key mappings, use the "Control" tab on the [Settings](how-to-use.md#settings-screen) window.

## Mouse Controls

Games can also use the mouse, for example to look around while moving with `WASD`. This is an experimental, simulator only feature, as Roku devices have no mouse support, and it's disabled by default. To use it:

1. Enable **Capture the Mouse on Display Click** in the "Control" tab on the [Settings](how-to-use.md#settings-screen) window.
2. Run an app that has `mouse_controls=1` in its `manifest`. Other apps never capture the mouse.
3. Click the display to capture the mouse, and press `Esc` to release it. It's also released when the simulator loses the focus or the app ends.

While the mouse is captured, the status bar shows how to release it, and the Home key, paste, double click for full screen and the menu shortcuts that use `Ctrl`, `Alt` or `Cmd` are disabled, so they don't interfere with the game.

### Try It with Orb Hunt

**Orb Hunt** is a small first-person demo game: find and shoot the 8 orbs as fast as you can. With the setting above enabled:

1. Download [orb-hunt.zip](https://github.com/lvcabral/brs-desktop/releases/download/v2.7.1/orb-hunt.zip) from the [v2.7.1 release](https://github.com/lvcabral/brs-desktop/releases/tag/v2.7.1).
2. Open it with **File > Open App Package**, then click the display.

| Input         | Action                                                 |
|---------------|--------------------------------------------------------|
| Mouse         | Look around                                            |
| W, A, S and D | Move                                                   |
| Left click    | Shoot                                                  |
| Wheel         | Change the mouse sensitivity                           |
| R             | Start a new game                                       |
| Esc           | Release the mouse, press it again to close the game    |

Without the mouse, use the arrow keys to turn and move, and `Enter` to shoot. The source code is inside the zip file, as an example of how to read the mouse.

### Use the Mouse in Your App

To learn how to read the mouse in your app, check the [engine documentation](https://github.com/lvcabral/brs-engine/blob/master/docs/remote-control.md#mouse-controls).
