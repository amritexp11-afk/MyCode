Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
cmdPath = scriptDir & "\StartMyCode.cmd"

' 0 = hidden window, False = do not wait for script exit
WshShell.Run "cmd.exe /c """ & cmdPath & """", 0, False