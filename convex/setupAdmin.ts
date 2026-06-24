import { internalMutation } from "./_generated/server";

export const makeAdmin = internalMutation({
  args: {},
  handler: async (ctx) => {
    // Get all users
    const users = await ctx.db.query("users").collect();
    
    if (users.length === 0) {
      throw new Error("No users found! Please go to http://localhost:3000/login and register an account first.");
    }

    // We'll elevate the most recently created user
    const latestUser = users[users.length - 1];

    await ctx.db.patch(latestUser._id, {
      role: "admin",
      participantId: "C2CADMIN-001"
    });

    console.log(`Successfully elevated user ${latestUser.email || latestUser.name} to Admin!`);
    return `Success! User ${latestUser.email || latestUser.name} is now an Admin. Refresh your browser!`;
  },
});
