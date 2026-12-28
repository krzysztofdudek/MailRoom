---
name: mail-room
description: Reach the person's laptop from this computer with Mail Room - open a web page or finish a sign-in there, show what runs on a port here, give the person a file, or take one they put aside for you. Use when the person has to see, open, sign in to or get something, when they say they left a file for you, or when Mail Room itself does something wrong.
---

# Mail Room

The person sits at their laptop, and you work on another computer. Mail Room is the bridge between the two.

## Which command when

```sh
mailroom open <url>             # a web page or a sign-in, in the browser on the laptop
mailroom give <path> [name]     # a file or a folder for the person; it says where it lies
mailroom show <port> [<to>]     # one link to what runs on a port here, or at an address such as http://172.17.0.2:8080
mailroom show                   # what is shown
mailroom show --off <port>      # end it; --off all ends all
mailroom take                   # what the person put into the box for agents
mailroom take <name>            # take one of it into this folder
mailroom status                 # whether it works, who is connected and what waits
```

- Links that tools open go to the laptop by themselves. Do not run `mailroom open` for them again.
- Give the person the link that `mailroom show` prints, never a localhost one of your own.
- After `mailroom give`, tell the person where the file lies.
- Each answer says what happened and what to do now. Read it and do that.

## Exit codes

0 means done, or that the request waits. 1 means refused, and the answer says why. For `mailroom status`, 1 means this side does not work, and its last line says what mends it; 3 means a host is only away.

## A request that waits

When the laptop is away or slow, `open` and `give` say that the request waits or still runs. Do not run it again. `mailroom status` shows what waits and how it ended. Leave a file that waits where it is. A page waits 10 minutes at most.

`take` does not wait for a laptop that is away: run it again when the laptop is back.

If `mailroom` is not on this computer, say so and do not install it.

## Reporting a fault

**A fault of Mail Room itself.** When it does something else than its texts say, and doing what `mailroom status` advises does not mend it, report it. Ten lines at most: what you did, what happened, what should have happened, the version, the system, and what `mailroom status` says. Replace every name, address, path and key by an invented one.
When a conversation called "Mail Room • Lead" is among this person's, send the report there. Otherwise look whether the fault is known (`gh issue list -R krzysztofdudek/MailRoom --state all --search "<words>"`, with general words, never a name or a path of the person). When it is not, show the person the exact text, and open the issue only after their yes.
