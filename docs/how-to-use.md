# How to Use the Application

## Menu Options

This section will describe the options available on the application menu, please notice that in **macOS** the options will be possibly in different location, as the OS has different standards than **Windows** and **Linux**.

<p align="center">
<img alt="Simulator Web and Desktop" src="images/app-menu.gif?raw=true"/>
</p>

### File Menu

- Open App Package - Allows the user to select a zip/bpk file to load an app
- Open from URL - Downloads a file to run on the simulator (zip/bpk or brs)
- Open Recent - Display a submenu with the recent opened files
- Save Screenshot - Saves the current app screen image to a png file
- Close App - Closes the current app

### Edit Menu

- Copy Screenshot - Copies the current screen image to the OS clipboard
- Paste - Types the text from the OS clipboard into the running app
- Settings - Opens the Settings configuration screen (see details below) - In macOS this option is under the Application menu

### Device Menu

- Display Modes - Defines the default UI resolution of the simulated device
  - SD 480p - Configure display with resolution of 720x480
  - HD 720p - Configure display with resolution of 1280x720
  - FHD 1080p - Configure display with resolution of 1920x1080
- TV Overscan Modes - Allows simulation of TV overscan effect
  - Disabled - Shows the entire image with no cropping or guide lines
  - Guide Lines - Shows a box delimiting a potential hidden area by the TV overscan
  - Enabled - Crops the image to simulate the TV overscan effect
- BrightScript App Localization - Submenu with all languages available for app localization
- Web Application Installer - See [documentation](remote-access.md#application-installer)
- External Control Protocol - See [documentation](remote-access.md#ecp-external-control-protocol)
- BrightScript Remote Console - See [documentation](remote-access.md#brightscript-remote-console)
- BrightScript Debug Server - See [documentation](remote-access.md#debug-server)
- Remote Screen - Streams the display to a browser on your network. See [documentation](remote-access.md#remote-screen)
- Deploy to Peer Roku - Toggles if the apps are also deployed to the real Roku device configured in the Settings
- Sync Control with Peer Roku - Toggles if the remote control commands are also sent to that device
- Reset Device - Resets the simulator releasing any app from the memory, also reloading Developer Tools

### View Menu

- Full Screen - Enter full screen mode. If you double click the display area it also toggles full screen mode (except while a game has the [mouse captured](control-reference.md#mouse-controls))
- Developer Tools - Open/Close the Developer Tools window (used to debug the Electron app and Javascript code).
- Editor and Console - Opens the editor and console window for debugging the BrightScript app/code. Clicking on the error icons in the side bar, also opens it. (see details below)
- Color Themes - Allows to select among the 3 available themes and the System theme</br>
![Screen Themes](images/screeshot-themes.png)
- Always on Top - Toggles if the application will stay on top of other windows when it loses focus
- Status Bar - Toggles if the status bar is displayed

### Help Menu

- Documentation - Opens project [README file](../README.md)
- Control Keyboard Reference - Opens the [remote control reference documentation](control-reference.md)
- Release Notes - Opens the [CHANGELOG file](../CHANGELOG.md)
- View License - Shows the [application license](../LICENSE)
- Check for Updates - Checks if there is a new version of the application available
- About - Shows the about dialog box - In macOS this option is under the Application menu

## Settings Screen

This screen allows the user to configure multiple features, including some not available on the menus. Most fields have tips below to explain the details of that particular configuration.

| Section         | What you can configure                                                                                   |
|-----------------|----------------------------------------------------------------------------------------------------------|
| General         | Startup, debugging and window options, and the color theme                                               |
| Code Editor     | Indentation, font size, and console log level and coloring                                               |
| Services        | The [remote access services](remote-access.md), and the maximum package size                             |
| Device          | Roku model, device and developer ids, registry by app and video auto-play                                |
| Control         | Keyboard mapping of the remote control, and the [mouse controls](control-reference.md#mouse-controls)    |
| Display         | Display mode, overscan, frame rate, statistics overlay and UI transitions                                |
| Audio           | Simultaneous streams, volume, preferred language and mute                                                |
| Localization    | Language, country, time zone and clock format                                                            |
| Captioning      | Closed captions mode, language and style                                                                 |
| Peer Roku       | The real Roku device that receives the apps and the remote control commands                              |
| Deep Linking    | Input parameters sent when an app is executed                                                            |
| External Volume | The zip file mounted as `ext1:/`                                                                         |
| Customization   | Custom feature flags returned by `roDeviceInfo.hasFeature()`                                             |

<p align="center">
<img alt="Simulator Web and Desktop" src="images/app-settings.gif?raw=true"/>
</p>

## Editor and Console

This screen can be used to write (or import) BrightScript code and run it directly in the Simulator, or just to debug any app currently running, using the Micro Debugger in the console.

![Editor and Console](images/editor-console.png)

## Command Line Options

Here are **optional** arguments you can use when starting the simulator at the command line:

```shell
"BrightScript Simulator" [-o <path>] [-f] [-m <dm>] [-e] [-r] [-b] [-s] [-w [<port>]] [-p <newpwd>] [-c] [-d]

"BrightScript Simulator" [<path>] [--fullscreen] [--mode=<dm>] [--ecp] [--rc] [--debug] [--screen]
                        [--web[=<port>]] [--pwd=<newpwd>] [--console] [--devtools]
```

|Argument                                |Description                                                                   |
|----------------------------------------|------------------------------------------------------------------------------|
|**-o** `<path>` or `<path>`             | Opens  a `.zip` or `.brs` when starting the simulator.                       |
|**-f** or **--fullscreen**              | Opens the simulator in **full screen mode** (double-click screen to switch). |
|**-m** `<dm>` or **--mode=**`<dm>`      | Changes the **display mode**. Options are: `sd`, `hd`, or `fhd`.             |
|**-e** or **--ecp**                     | Enables [ECP and SSDP servers](https://developer.roku.com/en-ca/docs/developer-program/debugging/external-control-api.md) to allow remote control and detection.|
|**-r** or **--rc**                      | Enables a telnet server on port 8085 to allow **Remote Console** monitoring. |
|**-b** or **--debug**                   | Enables the **Debug Server** on port 8080 for remote debugging commands.     |
|**-s** or **--screen**                  | Enables **Remote Screen**, a WebRTC video feed of the display, on port 8090. |
|**-w** `[<port>]` or **--web**`[=<port>]`| Enables **Web Installer** on port 80 optionally set and save a custom `<port>`.|
|**-p** `<newpwd>` or **--pwd=**`<newpwd>`| Changes the **Web Installer** password and saves it on local storage.       |
|**-c** or **--console**                 | Opens the **BrightScript console** when starting the simulator.              |
|**-d** or **--devtools**                | Opens the **developer tools** when starting the simulator.                   |

