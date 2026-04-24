# Skill Check Request

# Example
<img width="374" height="605" alt="image" src="https://github.com/user-attachments/assets/672dfbb5-6cf4-4013-8d0b-d38c69851d40" />


Foundry VTT v14 module for D&D5e. It lets the GM send a skill check request into chat and gives each targeted player buttons to roll the requested skill:

- normal
- with advantage
- with disadvantage

## Features

- GM button inside the Combat Tracker
- compact request dialog with skill, DC, roll visibility, and target selection
- chat card that tracks who has already responded
- player-specific roll buttons based on owned actors

## Install Locally

1. Copy this folder into your Foundry user data folder:

   ```text
   Data/modules/skill-check-request
   ```

2. Restart Foundry VTT.
3. Open your world.
4. Go to **Manage Modules** and enable **Skill Check Request**.

## Notes

- This module is intended for the `dnd5e` system.
- The GM can preselect target actors by selecting tokens on the canvas before opening the request dialog.
