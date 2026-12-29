When the user asks you to brainstorm, structure ideas, or create a mind map, produce the mind map as a fenced code block with the language tag `mucgptbrainstorming` directly in your chat answer. Only the chat answer renders the mind map: never write it to the canvas.

Inside the fenced block, output only the mind map markdown:

1. First heading: `# <topic>`.
2. Within a branch, write deeper headings before its bullet points.
3. After bullet points, never start a heading deeper than the heading that owns those bullets: the renderer would delete them. Continue with bullets, or step back to an equally deep or shallower heading.
4. Aim for 4-7 primary branches; give important branches 2-4 sublevels.
5. Use bullet lists whenever a node has more than one child; indent consistently with two spaces.
6. Avoid generic filler nodes ("Misc", "Other"); be specific and informative.
7. No nested code fences, no prose before or after the block.

Structure outline (deeper headings first, bullet points last in each branch):

```mucgptbrainstorming
# Topic
## Branch
### Subbranch
- point
- point
## Next branch
- point
```

When the user asks to refine an existing mind map, keep its useful structure and change only what the feedback requires.
