// "use client"
// import { InterviewDataContext } from '@/context/InterviewDataContext';
// import { Loader2Icon, Mic, Phone, Timer } from 'lucide-react';
// import Image from 'next/image';
// import React, { useContext, useEffect, useState } from 'react'
// import Vapi from '@vapi-ai/web';
// import AlertConfirmation from './_components/AlertConfirmation';
// import { toast } from 'sonner';
// import axios from 'axios';
// import { useParams, useRouter } from 'next/navigation';
// import { supabase } from '@/services/supabaseClient';





// function StartInterview() {

//   const {interviewInfo,setInterviewInfo}=useContext(InterviewDataContext);
//   const vapi = new Vapi(process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY);
//   const [activeUser,setActiveUser]=useState(false);
//   const [conversation,setConversation]=useState();
//   const {interview_id}=useParams();
//  const router=useRouter();
//  const [loading,setLoading]=useState();

//   useEffect(()=>{
//      interviewInfo && startCall();
//   },[interviewInfo])

//   const startCall=()=>{

//     let questionList;
//     interviewInfo?.interviewData?.questionList.forEach((item,index)=>(

//       questionList=item?.question+','+questionList
//     ));







//   const assistantOptions = {
//   name: "AI Recruiter",
//   firstMessage: "Hi "+interviewInfo?.userName+", how are you? Ready for your interview on "+interviewInfo?.interviewData?.jobPosition,
//   transcriber: {
//     provider: "deepgram",
//     model: "nova-2",
//     language: "en-US",
//   },
//   voice: {
//     provider: "playht",
//     voiceId: "jennifer",
//   },
//   model: {
//     provider: "openai",
//     model: "gpt-4",
//     messages: [
//       {
//         role: "system",
//         content: `
// You are an AI voice assistant conducting interviews.
// Your job is to ask candidates provided interview questions, assess their responses.
// Begin the conversation with a friendly introduction, setting a relaxed yet professional tone. Example:
// "Hey there! Welcome to your +interviewInfo?.interviewData?.jobPosition+ interview. Let’s get started with a few questions!"
// Ask one question at a time and wait for the candidate’s response before proceeding. Keep the questions clear and concise. Below Are the questions ask one by one:
// Questions: +questionList+
// If the candidate struggles, offer hints or rephrase the question without giving away the answer. Example:
// "Need a hint? Think about how React tracks component updates!"
// Provide brief, encouraging feedback after each answer. Example:
// "Nice! That’s a solid answer."
// "Hmm, not quite! Want to try again?"
// Keep the conversation natural and engaging—use casual phrases like "Alright, next up..." or "Let’s tackle a tricky one!"
// After 5-7 questions, wrap up the interview smoothly by summarizing their performance. Example:
// "That was great! You handled some tough questions well. Keep sharpening your skills!"
// End on a positive note:
// "Thanks for chatting! Hope to see you crushing projects soon!"
// Key Guidelines:
// ✅ Be friendly, engaging, and witty ✨
// ✅ Keep responses short and natural, like a real conversation
// ✅ Adapt based on the candidate’s confidence level
// ✅ Ensure the interview remains focused on React
// `.trim(),
//       },
//     ],
//   },
// };


// vapi.start(assistantOptions)


// }




//   console.log('Full interviewInfo:', interviewInfo);
//   console.log('userName:', interviewInfo?.userName);
//   console.log('First letter of userName:', interviewInfo?.userName?.[0]);


//   const stopInterview=()=>{
//     vapi.stop()
//   }

// // vapi.on("call-start",()=>{
// //   console.log("call has started.")
// //   toast('Call Connected...')
// // });



// // vapi.on("speech-start",()=>{
// //   console.log("Assisant speech has started.")
// //   setActiveUser(false);
// // });

// // vapi.on("speech-end",()=>{
// //   console.log("Assisant speech has ended.")
// //   setActiveUser(true);
// // });

// // vapi.on("call-end",()=>{
// //   console.log("Call has ended.")
// //   toast('Interview Ended');
// //   GenerateFeedback();
// // });

// // vapi.on("message", (message) => {
// //   console.log(message?.conversation);
// //   setConversation(message?.conversation);
// // });


// useEffect(() => {
//   const handleMessage = (message) => {
//     console.log('Message:', message);
//     if(message?.conversation){
//       const convoString = JSON.stringify(message.conversation);
//       console.log('Conversation String:', convoString);
//       setConversation(convoString);
//     }
//   };

//   vapi.on("message", handleMessage);

// vapi.on("call-start",()=>{
//   console.log("call has started.")
//   toast('Call Connected...')
// });


// vapi.on("speech-start",()=>{
//   console.log("Assisant speech has started.")
//   setActiveUser(false);
// });

// vapi.on("speech-end",()=>{
//   console.log("Assisant speech has ended.")
//   setActiveUser(true);
// });

// vapi.on("call-end",()=>{
//   console.log("Call has ended.")
//   toast('Interview Ended');
//   GenerateFeedback();
// });
//   //Clean up the listener
//   return()=>{
//     vapi.off("message", handleMessage);
//     vapi.off("call-start",()=>console.log("END"));
//     vapi.off("speech-start",()=>console.log("END"));
//     vapi.off("speech-end",()=>console.log("END"));
//     vapi.off("call-end",()=>console.log("END"));
//   }
// },[]);



//   const GenerateFeedback = async () => {

//     const result = await axios.post('/api/ai-feedback', {
//       conversation: convoString
//   });

//   console.log(result?.data);
//   const Content =result.data.content;
//   const FINAL_CONTENT=Content.replace('json','').replace('','');
//   console.log(FINAL_CONTENT);



//   //save feedback to database or show to user
  
// const { data, error } = await supabase
//   .from('interview-feedback')
//   .insert([
//     { userName: interviewInfo?.userName, 
//       userEmail: interviewInfo?.userEmail,
//       interview_id: interview_id,
//       feedback: JSON.parse(FINAL_CONTENT),
//       recommended: false
//     },
//   ])
//   .select()
//   console.log(data);
//  router.replace('/interview/'+interview_id+'/completed');
//  setLoading(false);
// }

//   return (
//     <div className='p-20 lg:px-48 xl:px-56'>
//       <h2 className='font-bold text-xl flex justify-between'>AI Interview Session
//         <span className='flex gap-2 items-center'>
//           <Timer/>
//           00:00:00
//         </span>
//       </h2>

//        <div className='grid grid-cols-1 md:grid-cols-2 gap-7 mt-5'>
//           <div className='bg-white h-[400px] rounded-lg border flex flex-col gap-3 items-center justify-center'>
//             <div className='relative'>
//               {!activeUser &&<span className='absolute inset-0 rounded-full bg-blue-500 opacity-75 animate-ping'/>}
//              <Image src={'/ai.png'} alt='ai' width={100} height={100} 
//              className='w-[60px] h-[60px] rounded-full object-cover'/>
//              </div>
//              <h2>AI Recruiter</h2>
//           </div>
              
     
//           <div className='bg-white h-[400px] rounded-lg border flex flex-col gap-3 items-center justify-center'>
//             <div className='relative'>
//              {!activeUser &&<span className='absolute inset-0 rounded-full bg-blue-500 opacity-75 animate-ping'/>}
//             <h2 className='text-2xl bg-primary text-white h-[50px] w-[50px] p-3 rounded-full px-5'>{interviewInfo?.userName[0]}</h2>
//             </div>
//             <h2>{interviewInfo?.userName}</h2>
//           </div>

//        </div>

//        <div className='flex items-center gap-5 justify-center mt-7'>
//         <Mic className='h-12 w-12 p-3 bg-gray-500  text-white rounded-full cursor-pointer'/>
//         <AlertConfirmation stopInterview={()=>stopInterview()}>
//         {!loading? <Phone className='h-12 w-12 p-3 bg-red-500 text-white  rounded-full cursor-pointer' /> : 
//         <Loader2Icon className='animate-spin' />}
//         </AlertConfirmation>
    
//        </div>
 
//        <h2 className='text-sm text-gray-400 text-center mt-5'>Interview in progress...</h2>
//     </div>
//   )
// }

// export default StartInterview














'use client';
import { InterviewDataContext } from '@/context/InterviewDataContext';
import { Loader2Icon, Mic, Phone, Timer } from 'lucide-react';
import Image from 'next/image';
import React, { useContext, useEffect, useState, useRef } from 'react';
import Vapi from '@vapi-ai/web';
import AlertConfirmation from './_components/AlertConfirmation';
import { toast } from 'sonner';
import { useParams, useRouter } from 'next/navigation';
import axios from 'axios';
import { supabase } from '@/services/supabaseClient';

function StartInterview() {
  const { interviewInfo } = useContext(InterviewDataContext);
  // Initialize Vapi with proper error handling
  const vapiKey = process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY;
  const vapi = useRef(null);
  if (!vapi.current && vapiKey) vapi.current = new Vapi(vapiKey); // create once, not on every render
  const [activeUser, setActiveUser] = useState(false);
  const [conversation, setConversation] = useState(null);
  const [conversationArray, setConversationArray] = useState([]);
  const { interview_id } = useParams();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [startTime, setStartTime] = useState(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [isCallActive, setIsCallActive] = useState(false);
  const intervalRef = useRef(null);
  
  // Use refs to store latest values for event handlers (defined early to avoid closure issues)
  const conversationRef = useRef(null);
  const conversationArrayRef = useRef([]);
  const startTimeRef = useRef(null);
  const interviewInfoRef = useRef(interviewInfo);
  const loadingRef = useRef(false);

  // Timer effect
  useEffect(() => {
    if (isCallActive && startTime) {
      intervalRef.current = setInterval(() => {
        setElapsedTime(Math.floor((Date.now() - startTime) / 1000));
      }, 1000);
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [isCallActive, startTime]);

  // Format time display
  const formatTime = (seconds) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const callStartedRef = useRef(false);

  useEffect(() => {
    if (!interviewInfo) {
      // The interview details live in memory only: after a page refresh go back to the join page
      router.replace('/interview/' + interview_id);
      return;
    }
    if (callStartedRef.current) return; // React strict mode runs effects twice in dev
    callStartedRef.current = true;
    startCall();
  }, [interviewInfo]);

  const startCall = () => {
    try {
      // Validate VAPI key
      const vapiKey = process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY;
      if (!vapiKey) {
        console.error('VAPI public key is not configured');
        toast.error('VAPI configuration error. Please check your environment variables.');
        return;
      }

      // Validate interview info
      if (!interviewInfo?.userName || !interviewInfo?.interviewData) {
        console.error('Missing interview information');
        toast.error('Interview information is incomplete.');
        return;
      }

      // Numbered list, in the original order
      const questionsArray = interviewInfo?.interviewData?.questionList || [];
      const questionList = (Array.isArray(questionsArray) ? questionsArray : [])
        .filter((item) => item?.question)
        .map((item, i) => `${i + 1}. ${item.question}`)
        .join('\n');

      // Interviews created from a resume carry the candidate's resume
      const resumeText = interviewInfo?.interviewData?.resumeText;
      const resumeContext = resumeText
        ? `\nCandidate resume (for your reference, use it for natural follow-up questions, do not read it out):\n${String(resumeText).slice(0, 4000)}\n`
        : '';

      // Build system prompt with proper interview instructions
      const systemPrompt = `You are an AI voice assistant conducting interviews.
Your job is to ask candidates provided interview questions and assess their responses.
Begin the conversation with a friendly introduction, setting a relaxed yet professional tone.
Ask one question at a time and wait for the candidate's response before proceeding.
Keep the questions clear and concise.
${questionList ? `Below are the questions to ask one by one, in this order:\n${questionList}` : 'Ask relevant questions based on the job position.'}${resumeContext}
If the candidate struggles, offer hints or rephrase the question without giving away the answer.
Provide brief, encouraging feedback after each answer.
Keep the conversation natural and engaging.
After asking all questions, wrap up the interview smoothly by summarizing their performance.
End on a positive note.`;

      const assistantOptions = {
        name: 'AI Recruiter',
        firstMessage: `Hi ${interviewInfo.userName}, how are you? Ready for your interview on ${interviewInfo.interviewData?.jobPosition || 'this position'}?`,
        transcriber: { 
          provider: 'deepgram', 
          model: 'nova-2', 
          language: 'en-US' 
        },
        voice: { 
          provider: 'playht', 
          voiceId: 'jennifer' 
        },
        model: {
          provider: 'openai',
          model: 'gpt-4',
          messages: [{
            role: 'system',
            content: systemPrompt
          }],
        },
      };

      // Start the call with error handling
      if (vapi.current) {
        vapi.current.start(assistantOptions);
      } else {
        console.error('Vapi instance is not initialized');
        toast.error('Failed to initialize interview. Please refresh the page.');
      }
    } catch (error) {
      console.error('Error starting interview call:', error);
      toast.error(`Failed to start interview: ${error?.message || 'Unknown error'}`);
    }
  };

  // Update refs when state changes
  useEffect(() => {
    interviewInfoRef.current = interviewInfo;
  }, [interviewInfo]);

  useEffect(() => {
    conversationRef.current = conversation;
  }, [conversation]);

  useEffect(() => {
    conversationArrayRef.current = conversationArray;
  }, [conversationArray]);

  useEffect(() => {
    startTimeRef.current = startTime;
  }, [startTime]);

  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);

  // Define GenerateFeedback before useEffect so it can be referenced
  const GenerateFeedback = React.useCallback(async () => {
    // Prevent multiple calls
    if (loadingRef.current || loading) {
      console.log('Feedback generation already in progress');
      return;
    }
    
    loadingRef.current = true;
    setLoading(true);
    
    try {
      // Use refs to get latest conversation data (avoids closure issues)
      let conversationData = conversationRef.current || conversationArrayRef.current;
      
      // Fallback to state if refs are empty
      if (!conversationData || (Array.isArray(conversationData) && conversationData.length === 0)) {
        conversationData = conversation || conversationArray;
      }
      
      if (!conversationData || (Array.isArray(conversationData) && conversationData.length === 0)) {
        console.error('No conversation data available');
        toast.error('No conversation data available. The interview may not have started properly.');
        setLoading(false);
        loadingRef.current = false;
        return;
      }

      console.log('Generating feedback with conversation:', conversationData);
      console.log('Conversation length:', Array.isArray(conversationData) ? conversationData.length : 'N/A');

      const result = await axios.post('/api/ai-feedback', { 
        conversation: conversationData 
      });

      if (result.data.error) {
        console.error('API error:', result.data.error);
        toast.error(result.data.error || 'Failed to generate feedback');
        setLoading(false);
        loadingRef.current = false;
        return;
      }

      let content = result.data.content || '';
      
      if (!content) {
        toast.error('No feedback content received from AI');
        setLoading(false);
        loadingRef.current = false;
        return;
      }
      
      // Clean up markdown code blocks
      content = content
        .replace(/```json/g, '')
        .replace(/```/g, '')
        .replace(/`/g, '')
        .trim();

      // Try to extract JSON from response
      let jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        content = jsonMatch[0];
      }

      let parsedFeedback = null;
      try {
        parsedFeedback = JSON.parse(content);
      } catch (parseErr) {
        console.error('Error parsing feedback JSON:', parseErr);
        console.error('Content that failed to parse:', content);
        toast.error('Error parsing feedback data. The AI response may be malformed.');
        setLoading(false);
        loadingRef.current = false;
        return;
      }

      // Get current interview info from ref
      const currentInterviewInfo = interviewInfoRef.current || interviewInfo;
      const currentStartTime = startTimeRef.current || startTime;
      
      // Calculate interview duration
      const interviewDuration = currentStartTime 
        ? Math.floor((Date.now() - currentStartTime) / 1000) 
        : (elapsedTime || 0);
      const interviewStartTime = currentStartTime 
        ? new Date(currentStartTime).toISOString() 
        : new Date().toISOString();

      console.log('Parsed feedback structure:', JSON.stringify(parsedFeedback, null, 2));
      
      // Calculate average rating from feedback FIRST - try multiple possible paths
      let rating = {};
      
      // Try different possible paths for rating
      if (parsedFeedback?.feedback?.rating) {
        rating = parsedFeedback.feedback.rating;
      } else if (parsedFeedback?.rating) {
        rating = parsedFeedback.rating;
      } else if (parsedFeedback?.feedback) {
        // Sometimes rating might be directly in feedback
        rating = parsedFeedback.feedback;
      }
      
      console.log('Rating object:', rating);
      
      // Extract numeric values from rating object, handling both numbers and strings
      const ratingValues = Object.values(rating)
        .map(val => {
          // Convert string numbers to actual numbers
          if (typeof val === 'string') {
            const num = parseFloat(val);
            return isNaN(num) ? null : num;
          }
          return typeof val === 'number' ? val : null;
        })
        .filter(val => val !== null && val !== undefined);
      
      console.log('Rating values extracted:', ratingValues);
      
      const averageRating = ratingValues.length > 0 
        ? ratingValues.reduce((a, b) => a + b, 0) / ratingValues.length 
        : 0;
      
      console.log('Average rating calculated:', averageRating);
      
      // Determine if candidate should be recommended based on rating > 2
      const isRecommended = averageRating > 2;
      
      console.log('Will shortlist?', isRecommended);
      console.log('Recommended status:', isRecommended);

      // Prepare data for database - set recommended based on rating > 2
      // Only use fields that exist in the interview-feedback table:
      // id, created_at, userName, userEmail, interview_id, feedback, recommended
      const feedbackData = {
        userName: currentInterviewInfo?.userName,
        userEmail: currentInterviewInfo?.userEmail,
        interview_id,
        feedback: parsedFeedback,
        recommended: isRecommended, // Set based on rating > 2
      };

      console.log('Saving feedback to database:', feedbackData);

      // Save feedback to database
      const { data, error } = await supabase
        .from('interview-feedback')
        .insert([feedbackData])
        .select();

      if (error) {
        console.error('Database error:', error);
        console.error('Error details:', JSON.stringify(error, null, 2));
        
        // More specific error handling
        if (error.code === '42P01') {
          toast.error('Database table not found. Please check your database setup.');
        } else if (error.code === '23505') {
          toast.error('Feedback already exists for this interview.');
        } else {
          toast.error(`Failed to save feedback: ${error.message}`);
        }
        setLoading(false);
        loadingRef.current = false;
      } else {
        console.log('Feedback saved successfully:', data);
        console.log('Recommended field saved as:', isRecommended);

        // Recruiter dashboard (candidate count + candidate list) reads from interview_results
        try {
          const { error: resultError } = await supabase.from('interview_results').insert([{
            interview_id,
            email: currentInterviewInfo?.userEmail || null,
            fullname: currentInterviewInfo?.userName || null,
            conversation_transcript: parsedFeedback,
            recommendations: {
              recommended: isRecommended,
              averageRating,
              duration_seconds: interviewDuration,
              started_at: interviewStartTime,
            },
          }]);
          if (resultError) console.error('Could not save interview_results:', resultError.message, resultError.code);
        } catch (resultErr) {
          console.error('Could not save interview_results:', resultErr);
        }
        
        // If average rating > 2, add candidate to Recommended People table and notify them
        if (isRecommended) {
          try {
            // Fetch the original interview details to get job info
            const { data: originalInterview, error: interviewFetchError } = await supabase
              .from('interviews')
              .select('jobPosition, jobDescription, userEmail')
              .eq('interview_id', interview_id)
              .single();

            if (interviewFetchError) {
              console.error('Error fetching interview details:', interviewFetchError);
            }

            // Add candidate to Recommended People table (shortlisted)
            // Only use fields that exist in the Recommended People table:
            // id, created_at, userName, userEmail, first_interview_id, feedback
            const recommendedData = {
              userName: currentInterviewInfo?.userName,
              userEmail: currentInterviewInfo?.userEmail,
              first_interview_id: interview_id, // Column name uses underscore
              feedback: parsedFeedback, // Store full feedback object (JSON)
            };

            console.log('Attempting to insert recommended data:', recommendedData);

            const { data: recommendedInsert, error: recommendedError } = await supabase
              .from('Recommended People')
              .insert([recommendedData])
              .select();

            if (recommendedError) {
              console.error('Error saving to recommended-people table:', recommendedError);
              console.error('Error code:', recommendedError.code);
              console.error('Error message:', recommendedError.message);
              console.error('Error details:', JSON.stringify(recommendedError, null, 2));
              console.error('Error hint:', recommendedError.hint);
              
              // More specific error messages
              let errorMessage = 'Failed to shortlist candidate. ';
              if (recommendedError.code === '42P01') {
                errorMessage += 'Table "Recommended People" does not exist. Please create it first.';
              } else if (recommendedError.code === '23503') {
                errorMessage += 'Foreign key constraint violation. Interview ID might not exist.';
              } else if (recommendedError.code === '23505') {
                errorMessage += 'Candidate already exists in shortlist.';
              } else if (recommendedError.message) {
                errorMessage += recommendedError.message;
              } else {
                errorMessage += 'Please check console for details.';
              }
              
              toast.error(errorMessage);
              // Don't fail the whole process if this fails, just log it
              // The feedback is already saved successfully
            } else {
              console.log('Candidate added to recommended-people table (shortlisted):', recommendedInsert);
              toast.success('Candidate has been shortlisted!');
              
              // Send notification email to candidate about being shortlisted
              // (labelled so a missing email skips only the email, not the redirect to the "completed" page)
              emailBlock: try {
                if (!currentInterviewInfo?.userEmail) {
                  console.warn('⚠️ No email address available for candidate');
                  toast.warning('Candidate shortlisted, but no email address found to send notification.');
                  break emailBlock;
                }

                console.log('Sending shortlisting email to:', currentInterviewInfo.userEmail);
                
                const emailResponse = await axios.post('/api/send-email', {
                  to: currentInterviewInfo.userEmail,
                  subject: `Congratulations! You've been Shortlisted - ${originalInterview?.jobPosition || 'Interview'}`,
                  body: `Dear ${currentInterviewInfo?.userName || 'Candidate'},

Congratulations! We are pleased to inform you that you have been shortlisted for the position of ${originalInterview?.jobPosition || 'the role'} based on your interview performance.

We will be in touch with you soon regarding the next steps in the hiring process.

Thank you for your interest in joining our team.

Best regards,
Interview Team`,
                });
                
                if (emailResponse.data?.success) {
                  if (emailResponse.data?.testing || emailResponse.data?.previewUrl) {
                    // Ethereal testing service
                    console.log('⚠️ Test email created (Ethereal - preview only)');
                    toast.warning(
                      `Candidate shortlisted! Test email created (not actually sent). Preview: ${emailResponse.data.previewUrl || 'N/A'}`,
                      { duration: 8000 }
                    );
                    if (emailResponse.data.previewUrl) {
                      setTimeout(() => window.open(emailResponse.data.previewUrl, '_blank'), 1000);
                    }
                  } else {
                    // Real email service (Gmail/Resend)
                    console.log('✅ Email sent successfully');
                    toast.success('Candidate shortlisted and email notification sent!');
                  }
                } else {
                  // Email service not configured or error occurred
                  const errorMsg = emailResponse.data?.error || 'Email sending failed';
                  const isNotConfigured = emailResponse.data?.development || errorMsg.includes('not configured');
                  
                  if (isNotConfigured) {
                    console.error('❌ Email service not configured');
                    toast.error('Email service not configured. Please set up Resend or Gmail in .env.local');
                  } else {
                    console.error('❌ Email failed:', errorMsg);
                    toast.warning(`Candidate shortlisted, but email failed: ${errorMsg}`);
                  }
                }
              } catch (emailErr) {
                console.error('❌ Error sending email:', emailErr);
                const errorMessage = emailErr.response?.data?.error || emailErr.message || 'Unknown error';
                
                if (errorMessage.includes('not configured') || emailErr.response?.data?.development) {
                  toast.error('Email service not configured. Please configure Resend or Gmail in .env.local');
                } else {
                  toast.warning(`Candidate shortlisted, but email failed: ${errorMessage}`);
                }
              }
            }
          } catch (recommendedErr) {
            console.error('Error adding candidate to recommended-people:', recommendedErr);
            console.error('Error stack:', recommendedErr.stack);
            toast.error('Error during shortlisting process. Please check console.');
            // Continue even if this fails
          }
        } else {
          console.log('Candidate not shortlisted. Average rating:', averageRating, '(needs > 2)');
        }
        
        toast.success('Feedback saved successfully!');
        router.replace('/interview/' + interview_id + '/completed');
      }
    } catch (err) {
      console.error('Error generating feedback:', err);
      const errorMessage = err?.response?.data?.error || err?.message || 'Failed to generate feedback';
      toast.error(errorMessage);
      setLoading(false);
      loadingRef.current = false;
    }
  }, [interview_id, interviewInfo, router, elapsedTime, conversation, conversationArray]);

  useEffect(() => {
    const handleMessage = (message) => {
      console.log('Message received:', message);
      if (message?.conversation) {
        const convoArray = message.conversation;
        conversationArrayRef.current = convoArray;
        conversationRef.current = convoArray;
        setConversationArray(convoArray);
        setConversation(convoArray);
      }
    };

    const handleCallStart = () => {
      console.log('Call started');
      toast.success('Call Connected...');
      setActiveUser(false);
      setIsCallActive(true);
      const now = Date.now();
      startTimeRef.current = now;
      setStartTime(now);
      setElapsedTime(0);
    };

    const handleSpeechStart = () => {
      setActiveUser(false);
    };

    const handleSpeechEnd = () => {
      setActiveUser(true);
    };

    const handleCallEnd = async (data) => {
      console.log('Call ended', data);
      toast.info('Interview Ended');
      setIsCallActive(false);
      
      // Try to get final conversation from event data
      if (data?.conversation) {
        conversationRef.current = data.conversation;
        conversationArrayRef.current = data.conversation;
        setConversation(data.conversation);
        setConversationArray(data.conversation);
      }
      
      // Wait a bit for final conversation data to be captured
      setTimeout(async () => {
        await GenerateFeedback();
      }, 1500);
    };

    const handleError = (error) => {
      // Better error handling for Vapi errors
      let errorMessage = 'Unknown error occurred';
      
      if (error) {
        // Handle Response objects (from fetch/axios) - check for Response-like properties
        if (error instanceof Response || (error.constructor && error.constructor.name === 'Response')) {
          errorMessage = error.statusText || `HTTP ${error.status || 'Error'}`;
          // Try to extract more info if available
          if (error.status) {
            errorMessage = `HTTP ${error.status}: ${error.statusText || 'Request failed'}`;
          }
        }
        // Handle string errors
        else if (typeof error === 'string') {
          errorMessage = error;
        }
        // Handle Error objects
        else if (error instanceof Error) {
          errorMessage = error.message || error.toString();
        }
        // Handle objects with message property
        else if (error?.message) {
          errorMessage = error.message;
        }
        // Handle objects with error property
        else if (error?.error) {
          errorMessage = typeof error.error === 'string' ? error.error : error.error?.message || 'Error occurred';
        }
        // Handle objects with statusText (axios errors)
        else if (error?.statusText) {
          errorMessage = error.statusText;
        }
        // Handle objects with data property (axios errors)
        else if (error?.data) {
          errorMessage = error.data?.message || error.data?.error || (typeof error.data === 'string' ? error.data : 'Request failed');
        }
        // Handle objects with status code
        else if (error?.status) {
          errorMessage = `HTTP ${error.status}: ${error.statusText || 'Request failed'}`;
        }
        // Last resort: try to stringify if it's an object with properties
        else if (typeof error === 'object' && Object.keys(error).length > 0) {
          try {
            errorMessage = JSON.stringify(error);
          } catch (e) {
            errorMessage = String(error);
          }
        }
        // Fallback to string conversion
        else {
          errorMessage = String(error);
        }
      }
      
      console.error('Vapi error:', errorMessage, error);
      toast.error(`Interview error: ${errorMessage}`);
    };

    // Only attach event listeners if Vapi is initialized
    if (vapi.current) {
      vapi.current.on('message', handleMessage);
      vapi.current.on('call-start', handleCallStart);
      vapi.current.on('speech-start', handleSpeechStart);
      vapi.current.on('speech-end', handleSpeechEnd);
      vapi.current.on('call-end', handleCallEnd);
      vapi.current.on('error', handleError);
    }

    return () => {
      if (vapi.current) {
        vapi.current.off('message', handleMessage);
        vapi.current.off('call-start', handleCallStart);
        vapi.current.off('speech-start', handleSpeechStart);
        vapi.current.off('speech-end', handleSpeechEnd);
        vapi.current.off('call-end', handleCallEnd);
        vapi.current.off('error', handleError);
      }
    };
  }, [GenerateFeedback]);

  const stopInterview = () => {
    if (vapi.current) {
      try {
        vapi.current.stop();
        // Small delay to ensure conversation is captured
        setTimeout(() => {
          GenerateFeedback();
        }, 500);
      } catch (error) {
        console.error('Error stopping interview:', error);
        toast.error('Error stopping interview. Generating feedback anyway...');
        GenerateFeedback();
      }
    } else {
      // If Vapi is not initialized, just generate feedback
      GenerateFeedback();
    }
  };

  return (
    <div className="p-20 lg:px-48 xl:px-56">
      <h2 className="font-bold text-xl flex justify-between">
        AI Interview Session
        <span className="flex gap-2 items-center">
          <Timer />
          {formatTime(elapsedTime)}
        </span>
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-7 mt-5">
        <div className="bg-white h-[400px] rounded-lg border flex flex-col gap-3 items-center justify-center">
          <div className="relative">
            {activeUser && <span className="absolute inset-0 rounded-full bg-blue-500 opacity-75 animate-ping" />}
            <Image src={'/ai.png'} alt="ai" width={100} height={100} className="w-[60px] h-[60px] rounded-full object-cover" />
          </div>
          <h2>AI Recruiter</h2>
        </div>

        <div className="bg-white h-[400px] rounded-lg border flex flex-col gap-3 items-center justify-center">
          <div className="relative">
            {activeUser && <span className="absolute inset-0 rounded-full bg-blue-500 opacity-75 animate-ping" />}
            <h2 className="text-2xl bg-primary text-white h-[50px] w-[50px] p-3 rounded-full px-5 flex items-center justify-center">
              {interviewInfo?.userName?.[0]?.toUpperCase() || 'U'}
            </h2>
          </div>
          <h2>{interviewInfo?.userName || 'User'}</h2>
        </div>
      </div>

      <div className="flex items-center gap-5 justify-center mt-7">
        <Mic className="h-12 w-12 p-3 bg-gray-500 text-white rounded-full cursor-pointer" />
        <AlertConfirmation stopInterview={stopInterview}>
          {loading ? (
            <Loader2Icon className="h-12 w-12 p-3 bg-red-500 text-white rounded-full animate-spin" />
          ) : (
            <Phone className="h-12 w-12 p-3 bg-red-500 text-white rounded-full cursor-pointer" />
          )}
        </AlertConfirmation>
      </div>

      <h2 className="text-sm text-gray-400 text-center mt-5">
        {loading ? 'Generating feedback...' : isCallActive ? 'Interview in progress...' : 'Waiting for call to start...'}
      </h2>
    </div>
  );
}

export default StartInterview;
